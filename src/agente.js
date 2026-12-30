// O agente: recebe o webhook, filtra o grupo de suporte, espera o dono, pergunta pra IA e responde.
// Tudo que fala com o mundo (IA, Evolution, relógio, log) entra por "deps", pra dar pra testar sem rede.
'use strict';
const { extrair, ehDe, soConversa, dentroDoHorario, criarLimite } = require('./logica');

const BOAS_VINDAS = nome => `Seja bem-vindo(a)${nome ? ', ' + nome : ''}! Aqui é o assistente virtual 🤖\n` +
  'Esse é o grupo de suporte do Robô Vendedor de Sites. Comece pelo Guia de instalação na área de membros e, se travar em qualquer passo, manda a dúvida aqui com um print da tela que eu te ajudo.';
const BOAS_VINDAS_ALUNOS = () => 'Seja bem-vindo(a)! Aqui é o assistente virtual 🤖\nQualquer dúvida das aulas ou na hora de montar o seu site, manda aqui (com print da tela, se puder) que eu te ajudo.';
const AVISO_ESCALA = 'Vou olhar isso com calma e já te respondo 🙏';
const AVISO_AUDIO = 'Consegue mandar escrito ou um print da tela? Assim eu te respondo mais rápido 🙏';

const rotulo = (msg) => msg.tipo === 'imagem' ? `[print] ${msg.texto}` : msg.tipo === 'video' ? `[vídeo] ${msg.texto}`.trim() : msg.texto || '[áudio]';
// (\b do JS não entende letra com acento: por isso os limites com \p{L})
const PEDIU_SILENCIO = /n[ãa]o\s+me\s+respond[ae](?!\p{L})[^\n]{0,40}(?<!\p{L})(at[ée]|enquanto|antes)(?!\p{L})|(?<!\p{L})(espera|calma|pera)(?!\p{L})[^\n]{0,20}n[ãa]o\s+(terminei|acabei)/iu;
const TERMINOU = t => /(?<!\p{L})(terminei|acabei|finalizei|pronto|[ée] (s[óo] )?isso|s[óo] isso|pode responder)(?!\p{L})/iu.test(t) && !/n[ãa]o\s+(terminei|acabei|finalizei)|at[ée] eu/iu.test(t);

function criarAgente(cfg, deps) {
  const { ia, evo, log = () => {}, esperar = ms => new Promise(r => setTimeout(r, ms)), agora = () => Date.now() } = deps;
  const { membros = null, cliente = null } = deps;
  const ehCliente = perfil => Boolean(cliente) && /^conta\d+$/.test(perfil || ''); // grupo de suporte de um cliente da plataforma
  const grupos = cfg.grupos || new Map(cfg.grupo ? [[cfg.grupo, 'compradores']] : []);
  const vistos = new Set(), meus = new Set(), fila = [], conversas = new Map();
  const saindo = []; // textos que o agente mandou há pouco (o eco pode chegar antes do id)
  const limite = criarLimite(cfg.porHora || 20);
  let pausado = false;
  const lotes = new Map(); // grupo de cliente -> { msgs, segurar }
  // estado por conversa (grupo ou privado)
  const conv = chat => { if (!conversas.has(chat)) conversas.set(chat, { historico: [], ultimaDoDono: 0, pendente: null }); return conversas.get(chat); };

  const ehDono = m => ehDe(m.autor, cfg.dono);
  const telefone = m => (m.autor.find(j => /@s\.whatsapp\.net$/.test(j)) || '').split('@')[0];
  const marcarSaida = texto => { saindo.push({ texto, t: agora() }); while (saindo.length > 30) saindo.shift(); };
  // No número do próprio dono, mensagem "deMim" pode ser do agente (eco do que ele mandou) ou do dono digitando no celular.
  const ehDoAgente = m => meus.has(m.id) || saindo.some(s => s.texto === m.texto && agora() - s.t < 10 * 60e3);
  const enviarEm = async (chat, texto, citar, mencionar) => { marcarSaida(texto); const id = await evo.enviar(chat, texto, citar, mencionar); if (id) meus.add(id); return id; };
  const guardar = (chat, quem, texto) => { const h = conv(chat).historico; h.push(`${quem}: ${String(texto).slice(0, 500)}`); while (h.length > 15) h.shift(); };
  const aprender = deps.aprender || (async () => {});
  const donoEscreveu = msg => {
    const c = conv(msg.chat);
    c.ultimaDoDono = agora(); guardar(msg.chat, 'dono', msg.texto || '[imagem]');
    const p = c.pendente;
    if (!p) return;
    if (agora() - p.quando > 24 * 3600e3) { c.pendente = null; return; }
    // respondeu uma pergunta que o agente não soube: guarda pra próxima vez.
    // No privado vale a próxima mensagem do dono; no grupo, só se ele citar a pergunta (senão é conversa com outra pessoa).
    const respondeu = !msg.grupo || (msg.citada && msg.citada.id === p.msgId);
    if (!respondeu || !msg.texto) return;
    c.pendente = null;
    aprender({ perfil: p.perfil, pergunta: p.pergunta, resposta: msg.texto }).then(() => log({ acao: 'aprendeu', perfil: p.perfil, pergunta: p.pergunta })).catch(e => log({ acao: 'erro-aprender', erro: e.message }));
  };

  async function tratar(corpo) {
    if (corpo && /group[-_.]participants/i.test(corpo.event || '')) return boasVindas(corpo.data || {});
    const msg = extrair(corpo);
    if (!msg || vistos.has(msg.id)) return;
    vistos.add(msg.id); if (vistos.size > 5000) vistos.delete(vistos.values().next().value);

    if (!msg.grupo) return privado(msg);
    const perfil = grupos.get(msg.chat);
    if (!perfil) return;                                                            // outros grupos do número: ignora

    if (msg.deMim && (!cfg.mesmoNumero || ehDoAgente(msg))) { meus.add(msg.id); guardar(msg.chat, 'Assistente', msg.texto); return; }
    if (msg.deMim || ehDono(msg)) return donoEscreveu(msg);
    guardar(msg.chat, msg.nome || 'Pessoa', rotulo(msg));
    if (pausado) return log({ acao: 'pausado', msgId: msg.id });

    const direto = ehDe(msg.mencoes, cfg.robo) || (msg.citada && (meus.has(msg.citada.id) || ehDe([msg.citada.autor], cfg.robo)));
    if (msg.tipo === 'video' && !ehCliente(perfil)) return;                        // vídeo só interessa no grupo de cliente (troca de vídeo)
    if (ehCliente(perfil)) return juntarCliente(msg, { perfil, privado: false });
    if (msg.tipo === 'texto' && !direto && soConversa(msg.texto)) return log({ acao: 'social', msgId: msg.id, texto: msg.texto });

    return esperarEAtender(msg, { perfil, privado: false }, direto ? cfg.esperaMencao : cfg.esperaDono);
  }

  // Grupo de cliente: junta as mensagens seguidas e só responde quando a pessoa para de escrever.
  // "Não me responda até eu terminar" segura tudo até ela avisar que terminou (ou 30 min).
  async function juntarCliente(msg, ctx) {
    const t = msg.texto || '', chegou = agora();
    // "sim"/"não" pra uma proposta que está esperando: responde rápido, sozinho
    if (cliente.esperando && cliente.esperando(msg.chat) && cliente.ehSimOuNao(t)) return esperarEAtender(msg, ctx, cfg.esperaSim ?? 10e3);
    let l = lotes.get(msg.chat);
    if (!l) lotes.set(msg.chat, l = { msgs: [], segurar: 0 });
    l.msgs.push(msg);
    if (PEDIU_SILENCIO.test(t)) l.segurar = agora() + 30 * 60e3;
    else if (l.segurar && TERMINOU(t)) l.segurar = 0;
    await esperar(cfg.esperaCliente ?? 20e3);
    if (lotes.get(msg.chat) !== l || l.msgs[l.msgs.length - 1] !== msg) return;      // chegou mais coisa: a última mensagem cuida de tudo
    if (l.segurar > agora()) {
      await esperar(l.segurar - agora());
      if (lotes.get(msg.chat) !== l || l.msgs[l.msgs.length - 1] !== msg) return;
    }
    if (cfg.silenciado && cfg.silenciado(msg.chat)) { lotes.delete(msg.chat); return log({ acao: 'silenciado', msgId: msg.id, texto: t }); } // a equipe está cuidando na mão
    lotes.delete(msg.chat);
    for (const m of l.msgs) if (m.tipo === 'video' && m !== msg && cliente.anotarVideo) cliente.anotarVideo(m);
    const img = [...l.msgs].reverse().find(m => m.tipo === 'imagem');
    const base = msg.tipo === 'texto' && img ? { ...msg, tipo: 'imagem', mime: img.mime, idMidia: img.id } : msg;
    const texto = l.msgs.map(m => (m === msg ? m.texto : m.tipo === 'texto' ? m.texto : rotulo(m))).filter(Boolean).join('\n\n');
    if (!dentroDoHorario(cfg.horario, new Date(agora()))) { fila.push({ msg: { ...base, texto }, chegou, ctx }); return log({ acao: 'fila', msgId: msg.id }); }
    return atender({ ...base, texto }, chegou, ctx);
  }

  // Privado: a conversa "Você" (comandos), o dono digitando com alguém, ou alguém que é membro de um dos grupos.
  async function privado(msg) {
    if (!/@(s\.whatsapp\.net|lid)$/.test(msg.chat)) return;                       // status@broadcast, canais...: nunca
    // a conversa "Você": no número do dono, reconhece pelo chat (o autor pode vir com o número dele em qualquer conversa)
    if (cfg.mesmoNumero ? cfg.dono.includes(msg.chat) : ehDono(msg)) return !msg.deMim || cfg.mesmoNumero ? comando(msg) : undefined;
    if (msg.deMim) {
      if (!cfg.mesmoNumero) return;
      if (ehDoAgente(msg)) { meus.add(msg.id); return guardar(msg.chat, 'Assistente', msg.texto); }
      return donoEscreveu(msg);
    }
    if (!cfg.responderPrivado) return log({ acao: 'privado-desligado', msgId: msg.id }); // só responde nos grupos
    if (pausado) return;
    const perfil = membros ? await membros.perfilDe(msg.autor) : null;
    if (!perfil) return log({ acao: 'nao-membro', msgId: msg.id });
    if (msg.tipo === 'video') return;
    guardar(msg.chat, msg.nome || 'Pessoa', rotulo(msg));
    if (msg.tipo === 'texto' && soConversa(msg.texto)) return log({ acao: 'social', msgId: msg.id, texto: msg.texto });
    return esperarEAtender(msg, { perfil, privado: true }, cfg.esperaPrivado ?? cfg.esperaDono);
  }

  async function esperarEAtender(msg, ctx, ms) {
    const chegou = agora();
    await esperar(ms);
    if (!dentroDoHorario(cfg.horario, new Date(agora()))) { fila.push({ msg, chegou, ctx }); return log({ acao: 'fila', msgId: msg.id }); }
    return atender(msg, chegou, ctx);
  }

  async function atender(msg, chegou, ctx) {
    const c = conv(msg.chat);
    if (c.ultimaDoDono > chegou) return log({ acao: 'dono-respondeu', msgId: msg.id });
    if (!limite.pode(agora())) return log({ acao: 'limite', msgId: msg.id });
    if (msg.tipo === 'audio') { limite.usar(agora()); return responder(msg, ctx, AVISO_AUDIO, 'audio'); }

    let imagem = null;
    if (msg.tipo === 'imagem') {
      try { imagem = { mime: /^image\/(jpeg|png|webp|gif)$/.test(msg.mime) ? msg.mime : 'image/jpeg', b64: await evo.baixar(msg.idMidia || msg.id) }; }
      catch (e) { log({ acao: 'erro-imagem', msgId: msg.id, erro: e.message }); }
    }
    if (ehCliente(ctx.perfil)) return atenderCliente(msg, ctx, c, imagem);
    let d;
    const args = { historico: c.historico.slice(0, -1).join('\n'), msg, imagem, perfil: ctx.perfil, privado: ctx.privado };
    try { d = await ia.decidir(args); }
    catch (e) { log({ acao: 'erro-ia', msgId: msg.id, erro: String(e.message).slice(0, 200) }); d = { acao: 'escalar', resposta: '', recado: 'A IA falhou, responde você.' }; }

    if (d.acao === 'ignorar') return log({ acao: 'ignorar', msgId: msg.id, texto: msg.texto });
    limite.usar(agora());
    if (d.acao === 'escalar' && d.motivo === 'nao_sei' && ia.decidirForte) {
      try {
        const f = await ia.decidirForte(args);
        if (f.acao === 'responder' && f.resposta) return responder(msg, ctx, f.resposta, 'forte');
        if (f.recado) d.recado = f.recado;
      } catch (e) { log({ acao: 'erro-forte', msgId: msg.id, erro: String(e.message).slice(0, 200) }); }
    }
    if (d.acao === 'escalar') {
      if (msg.texto && d.motivo === 'nao_sei') c.pendente = { perfil: ctx.perfil, pergunta: msg.texto, msgId: msg.id, quando: agora() };
      await responder(msg, ctx, d.resposta || AVISO_ESCALA, 'escalar');
      const tel = telefone(msg);
      return evo.enviar(cfg.recados, `📩 *Suporte do robô* precisa de você\n${msg.nome || 'Comprador'}${tel ? ' (' + tel + ')' : ''}: "${(msg.texto || '[print/áudio]').slice(0, 300)}"\nResumo: ${d.recado || 'sem resumo'}`)
        .catch(e => log({ acao: 'erro-recado', erro: e.message }));
    }
    return responder(msg, ctx, d.resposta, 'responder');
  }

  async function atenderCliente(msg, ctx, c, imagem) {
    const conta = ctx.perfil.slice(5);
    let d;
    try { d = await cliente.atender({ msg, conta, historico: c.historico.slice(0, -1).join('\n'), imagem }); }
    catch (e) { log({ acao: 'erro-cliente', msgId: msg.id, erro: String(e.message).slice(0, 200) }); d = { acao: 'escalar', resposta: AVISO_ESCALA, recado: 'O assistente falhou, responde você.' }; }
    if (d.acao === 'ignorar') return log({ acao: 'ignorar', perfil: ctx.perfil, msgId: msg.id, texto: msg.texto });
    limite.usar(agora());
    await responder(msg, ctx, d.resposta, d.acao);
    if (d.acao === 'escalar') {
      return evo.enviar(cfg.recados, `📩 *Grupo do cliente (conta ${conta})* precisa de você\n${msg.nome || 'Cliente'}: "${(msg.texto || '[print/áudio]').slice(0, 300)}"\nResumo: ${d.recado || 'sem resumo'}`)
        .catch(e => log({ acao: 'erro-recado', erro: e.message }));
    }
  }

  async function responder(msg, ctx, texto, acao) {
    if (!texto) return;
    try { await enviarEm(msg.chat, texto, ctx.privado ? null : msg); guardar(msg.chat, 'Assistente', texto); log({ acao, perfil: ctx.perfil, msgId: msg.id, nome: msg.nome, texto: msg.texto, resposta: texto }); }
    catch (e) { log({ acao: 'erro-envio', msgId: msg.id, erro: e.message }); }
  }

  async function boasVindas(d) {
    const perfil = grupos.get(d.id);
    if (!perfil || d.action !== 'add' || pausado || ehCliente(perfil)) return;
    const novos = (d.participants || []).map(p => typeof p === 'string' ? p : p.id || p.phoneNumber).filter(j => j && !cfg.robo.includes(j) && !cfg.dono.includes(j));
    if (!novos.length) return;
    try { await enviarEm(d.id, perfil === 'alunos' ? BOAS_VINDAS_ALUNOS() : BOAS_VINDAS(''), null, novos); log({ acao: 'boas-vindas', perfil, novos: novos.length }); }
    catch (e) { log({ acao: 'erro-boas-vindas', erro: e.message }); }
  }

  async function comando(msg) {
    const t = msg.texto.toLowerCase().trim();
    let r;
    if (/^(pausar|pausa) suporte$/.test(t)) { pausado = true; r = 'Suporte pausado. Manda "voltar suporte" pra religar.'; }
    else if (/^voltar suporte$/.test(t)) { pausado = false; r = 'Suporte ligado de novo ✅'; }
    else if (/^status suporte$/.test(t)) r = `Suporte ${pausado ? 'PAUSADO' : 'ligado'}. Na fila: ${fila.length}. Horário: ${cfg.horario || '24h'}.`;
    if (r) { await evo.enviar(msg.chat, r).catch(() => {}); log({ acao: 'comando', texto: t }); }
  }

  // Chamado de tempos em tempos: atende quem chegou fora do horário, assim que o horário abre.
  async function andarFila() {
    if (!fila.length || !dentroDoHorario(cfg.horario, new Date(agora()))) return;
    while (fila.length) { const { msg, chegou, ctx } = fila.shift(); await atender(msg, chegou, ctx); }
  }

  return { tratar, andarFila, estado: () => ({ pausado, fila: fila.length, conversas: conversas.size }) };
}

module.exports = { criarAgente, AVISO_ESCALA, AVISO_AUDIO };
