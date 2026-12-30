// Grupo de suporte de um cliente da plataforma (perfil "conta<N>" no GRUPOS): tira dúvida do painel e
// faz alteração SIMPLES no robô dele (texto de mensagem do fluxo, horário/texto/dias/liga-desliga de disparo).
// Toda alteração é proposta antes e só vale depois do "sim" do cliente. Estrutura de fluxo = escala pro dono.
'use strict';
const fs = require('fs'), path = require('path');

const PASTA = path.join(__dirname, '..', 'conhecimento');
const MODELO = process.env.MODELO_CLIENTE || process.env.MODELO_IA || 'claude-haiku-5-5';
const VALIDADE = 60 * 60e3; // proposta vale 1 hora
const VIDEO_VALE = 3 * 60 * 60e3; // vídeo mandado no grupo fica disponível pra troca por 3 horas
const SIM = /^\s*(sim|s|pode|pode sim|confirmo|confirma|confirmado|isso|isso mesmo|ok|okay|beleza|blz|manda|aplica|fechado|perfeito|certo|pode aplicar|pode mudar|pode trocar)\b[\s!.,👍✅]*$/i;
const NAO = /^\s*(n[ãa]o|nao quero|cancela|cancelar|deixa|deixa assim|esquece|melhor n[ãa]o)\b/i;

const lerPasta = d => (fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.md')).sort() : [])
  .map(f => `<arquivo nome="${path.basename(d)}/${f}">\n${fs.readFileSync(path.join(d, f), 'utf8')}\n</arquivo>`).join('\n\n');

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function dadosDoRobo(textos, disparos, semRobo = { numeros: [] }) {
  const t = (textos.fluxos || []).map(f => `### Fluxo "${f.nome}" (fluxo: ${f.fluxo})\n` + (f.mensagens || []).map(m =>
    `- [id ${m.id}] bloco "${m.titulo || ''}": ${JSON.stringify(m.texto)}`).join('\n')).join('\n\n');
  const d = (disparos.disparos || []).map(x => `- [id ${x.id}] ${x.hora} (${(x.dias || []).length === 7 ? 'todo dia' : (x.dias || []).map(i => DIAS[i]).join(', ')}) ${x.ativo ? 'LIGADO' : 'DESLIGADO'}, grupo "${x.grupo}"${x.midia ? `, com arquivo ${x.midia}` : ''}${x.marcarTodos ? ', marca todos' : ''}${x.acaoGrupo ? `, ${x.acaoGrupo} o grupo` : ''}: ${JSON.stringify(x.texto)}`).join('\n');
  return `MENSAGENS DOS FLUXOS (o que o robô manda pros clientes; dá pra trocar o texto):\n${t || '(nenhuma)'}\n\nDISPAROS NOS GRUPOS (dá pra mudar horário, texto, dias e ligar/desligar):\n${d || '(nenhum)'}\n\nNÚMEROS SEM ROBÔ (o robô não responde nada pra eles, a conversa fica só com a atendente):\n${(semRobo.numeros || []).join(', ') || '(nenhum)'}`;
}

const SISTEMA = (conta, material, dados) => `Você é o assistente do dono da empresa num grupo de WhatsApp com um cliente que usa a plataforma, o robô de atendimento do dono. Fale em primeira pessoa como a equipe do dono ("eu ajusto", "já mudei"), português do Brasil, tom de WhatsApp, direto e simpático.

Você pode:
1. Tirar dúvida de como usar o painel e o robô, com base no material.
2. Propor trocar o TEXTO de uma mensagem do fluxo ("propor_texto"): escolha o id certo na lista abaixo e escreva o texto novo COMPLETO, exatamente como vai ficar (mantenha o que o cliente não pediu pra mudar, inclusive emojis, links, *negrito* e quebras de linha).
3. Propor mudar um DISPARO nos grupos ("propor_disparo"): horário (HH:MM), texto completo novo, dias (0=domingo ... 6=sábado) ou ligar/desligar.
5. Trocar o VÍDEO (ou imagem) de um DISPARO ("propor_video"): só quando o cliente JÁ mandou o vídeo novo aqui no grupo (aparece como [vídeo] na conversa e no aviso "VÍDEO RECEBIDO"). Ponha em "id" o disparo cujo arquivo vai ser trocado; o texto do disparo continua igual. Se ele pediu pra trocar vídeo mas ainda não mandou, "responder" pedindo pra mandar o vídeo aqui no grupo e dizer qual disparo é. Se mandou o vídeo e não dá pra saber qual disparo, "responder" perguntando, citando os disparos que têm arquivo (horário + do que se trata).
4. Desligar o robô para números específicos ("propor_sem_robo"): o robô para de responder esses números (nada de fluxo, IA ou etiqueta), a conversa fica só com a atendente. Para religar, use "remover": true. Copie os números exatamente como o cliente mandou, com DDD. Se o cliente perguntar se dá pra fazer isso mas não mandar os números, "responder" dizendo que sim e pedindo os números com DDD.

Você NÃO pode (escale pro dono com "escalar"): criar fluxo ou mensagem nova, apagar mensagem, mudar menu, opções, IA, caminhos, etiquetas, vídeo/arquivo das mensagens do fluxo no privado (só os vídeos dos DISPAROS você troca), criar disparo novo, conectar número, pagamento, problema técnico, robô respondendo errado, qualquer coisa fora da lista abaixo, ou se não tiver certeza de qual mensagem é.

Regras:
- Se o pedido estiver ambíguo (não dá pra saber qual mensagem ou o que mudar), "responder" com uma pergunta curta pra esclarecer.
- Nunca invente texto que o cliente não pediu. Se ele mandar o texto novo, use exatamente o dele (só corrija se ele pedir).
- "ignorar": conversa social, agradecimento, "ok", recado que não pede nada.
- Pedido de mudança NUNCA é "ignorar", mesmo sem pergunta e mesmo que você não consiga fazer. Ex.: "não responda isso para o cliente" (com uma resposta colada), "tira isso", "para de mandar tal coisa": se for mensagem da lista, proponha a troca; se for resposta escrita pela IA do robô ou não estiver na lista, "escalar".
- A mensagem nova pode juntar várias mensagens seguidas da mesma pessoa: leia tudo como um pedido só e responda UMA vez, cobrindo todos os pontos.
- Resposta curta (1 a 5 linhas), sem "oi"/nome no começo, no máximo 1 emoji, NUNCA travessão (— ou –).
- Em "escalar": "resposta" é um aviso curto de que você vai ver isso com o dono e já retorna; "recado" é 1 linha pro dono dizendo o que o cliente quer.
- "resumo" (nas propostas): 1 linha dizendo o que vai mudar, ex.: 'Trocar a mensagem "Pede o comprovante" do fluxo de pedidos'.

<material>
${material}
</material>

<robo_da_conta conta="${conta}">
${dados}
</robo_da_conta>

Sempre devolva chamando a ferramenta "decisao".`;

const FERRAMENTA = { name: 'decisao', description: 'O que fazer com a mensagem do cliente.', input_schema: { type: 'object', properties: {
  acao: { type: 'string', enum: ['confirmar', 'responder', 'propor_texto', 'propor_disparo', 'propor_video', 'propor_sem_robo', 'escalar', 'ignorar'] },
  numeros: { type: 'array', items: { type: 'string' }, description: 'propor_sem_robo: os números com DDD' },
  remover: { type: 'boolean', description: 'propor_sem_robo: true = religar o robô pra esses números' },
  resposta: { type: 'string', description: 'texto pro cliente (responder/escalar); vazio nas propostas' },
  resumo: { type: 'string', description: 'propostas: 1 linha do que muda' },
  fluxo: { type: 'string', description: 'propor_texto: o "fluxo" da mensagem' },
  id: { type: 'string', description: 'propor_texto: id da mensagem; propor_disparo/propor_video: id do disparo' },
  texto_novo: { type: 'string', description: 'propor_texto: o texto completo novo' },
  mudancas: { type: 'object', description: 'propor_disparo: só o que muda', properties: {
    hora: { type: 'string' }, texto: { type: 'string' }, ativo: { type: 'boolean' }, dias: { type: 'array', items: { type: 'integer' } } } },
  recado: { type: 'string', description: 'escalar: 1 linha pro dono' } },
  required: ['acao'] } };

// "pode ativar", "sim, já pode ativar"... (sem negação nem "depois")
const ATIVAR = t => /^\s*((sim|s|ok|claro|isso|pode)[\s,!.]+)*(j[áa]\s+)?(pode\s+)?(j[áa]\s+)?(ativar|ativa|ligar|liga)\b[^?]{0,30}$/i.test(t) && !/\b(n[ãa]o|depois|amanh[ãa]|ainda|s[óo]|mas|quando)\b/i.test(t);

function criarCliente({ arquivoPendentes = null, robo, chamarIA, baixar = null, pasta = PASTA, agora = () => Date.now(), log = () => {} }) {
  const pendentes = new Map(); // chat -> { tipo, conta, args, resumo, quando }
  const videos = new Map(); // chat -> { id, mime, quando }: último vídeo que o cliente mandou no grupo

  // Mudança preparada pela equipe esperando o "sim" (dados/pendentes.json): sobrevive a reinício e não vence em 1 hora.
  const lerArquivo = () => { try { return JSON.parse(fs.readFileSync(arquivoPendentes, 'utf8')); } catch { return {}; } };
  const doArquivo = chat => { const x = arquivoPendentes && lerArquivo()[chat]; return x ? { ...x, fixa: true } : null; };
  const tirarDoArquivo = chat => { const t = lerArquivo(); delete t[chat]; fs.writeFileSync(arquivoPendentes, JSON.stringify(t, null, 1)); };

  function material(conta) {
    return [lerPasta(path.join(pasta, 'plataforma')), lerPasta(path.join(pasta, `conta${conta}`))].filter(Boolean).join('\n\n');
  }

  async function aplicar(p) {
    if (p.tipo === 'semRobo') await robo(p.conta, p.args.remover ? 'semRoboRemover' : 'semRoboAdicionar', { numeros: p.args.numeros });
    else if (p.tipo === 'video') {
      if (!baixar) throw new Error('sem como baixar o vídeo');
      const b64 = await baixar(p.args.video.id);
      const ext = /quicktime/.test(p.args.video.mime) ? 'mov' : 'mp4';
      await robo(p.conta, 'alterarDisparo', { id: p.args.id, mudancas: { midia: { dados: `data:${p.args.video.mime};base64,${b64}`, nome: `video-novo.${ext}` } } });
    }
    else if (p.tipo === 'fluxo') await robo(p.conta, 'ativarPronto', p.args);
    else if (p.tipo === 'texto') await robo(p.conta, 'trocarTexto', { fluxo: p.args.fluxo, id: p.args.id, texto: p.args.texto });
    else await robo(p.conta, 'alterarDisparo', { id: p.args.id, mudancas: p.args.mudancas });
  }

  function textoProposta(p, disparos) {
    if (p.tipo === 'semRobo') {
      const l = p.args.numeros.map(n => `• ${n}`).join('\n');
      return p.args.remover
        ? `Vou *religar* o robô para estes números (ele volta a atender normalmente):\n${l}\n\nPosso aplicar? Responde *sim* pra confirmar.`
        : `Vou *desligar* o robô para estes números. Ele não responde mais nada pra eles, e as conversas ficam só com você:\n${l}\n\nPosso aplicar? Responde *sim* pra confirmar.`;
    }
    if (p.tipo === 'video') {
      const d = (disparos.disparos || []).find(x => x.id === p.args.id) || {};
      return `Vou trocar o vídeo do disparo das *${d.hora || '?'}* (${String(d.texto || '').split('\n')[0].replace(/[*_]/g, '').slice(0, 60)}) pelo vídeo que você mandou aqui. O texto continua igual.\n\nPosso aplicar? Responde *sim* pra confirmar.`;
    }
    if (p.tipo === 'texto') {
      return `Vou fazer esta alteração:\n*${p.resumo}*\n\nComo vai ficar:\n\n${p.args.texto}\n\nPosso aplicar? Responde *sim* pra confirmar.`;
    }
    const m = p.args.mudancas, d = (disparos.disparos || []).find(x => x.id === p.args.id) || {};
    const partes = [];
    if (m.hora) partes.push(`Horário: ${d.hora || '?'} ➜ ${m.hora}`);
    if (m.ativo !== undefined) partes.push(m.ativo ? 'Ligar o disparo' : 'Desligar o disparo (pausa, não apaga)');
    if (m.dias) partes.push(`Dias: ${m.dias.length === 7 ? 'todo dia' : m.dias.map(i => DIAS[i]).join(', ')}`);
    if (m.texto) partes.push(`Texto novo:\n\n${m.texto}`);
    return `Vou fazer esta alteração:\n*${p.resumo}*\n\n${partes.join('\n')}\n\nPosso aplicar? Responde *sim* pra confirmar.`;
  }

  // devolve { acao: 'responder'|'escalar'|'ignorar', resposta, recado }
  async function atender({ msg, conta, historico, imagem }) {
    const chat = msg.chat, texto = String(msg.texto || '').trim();
    if (msg.tipo === 'video') videos.set(chat, { id: msg.id, mime: /^video\/(mp4|quicktime)$/.test(msg.mime) ? msg.mime : 'video/mp4', quando: agora() });
    const vid = videos.get(chat);
    const video = vid && agora() - vid.quando <= VIDEO_VALE ? vid : null;
    const p = pendentes.get(chat);
    if (p && agora() - p.quando > VALIDADE) pendentes.delete(chat);
    const viva = pendentes.get(chat) || doArquivo(chat);
    // mensagem atrasada, escrita antes da pergunta: não é resposta a ela (e já foi tratada)
    if (viva && viva.fixa && msg.quando && msg.quando < viva.quando) return { acao: 'ignorar' };
    const confirmar = async () => {
      pendentes.delete(chat);
      try { await aplicar(viva); if (viva.fixa) tirarDoArquivo(chat); log({ acao: 'cliente-aplicou', conta, resumo: viva.resumo }); if (viva.tipo === 'video') videos.delete(chat); return { acao: 'responder', resposta: viva.resposta || 'Pronto, alterado ✅ Já está valendo.' }; }
      catch (e) { log({ acao: 'cliente-erro-aplicar', conta, erro: e.message }); return { acao: 'escalar', resposta: 'Não consegui aplicar essa alteração agora. Vou ver com o dono e já te retorno.', recado: `Falhou ao aplicar "${viva.resumo}": ${e.message}` }; }
    };
    if (viva && (SIM.test(texto) || (viva.fixa && ATIVAR(texto)))) return confirmar();
    if (viva && NAO.test(texto)) { pendentes.delete(chat); if (viva.fixa) return { acao: 'responder', resposta: 'Tudo bem, deixo desativado. Quando quiser, é só me falar aqui "pode ativar".' }; return { acao: 'responder', resposta: 'Tudo bem, não mudei nada.' }; }

    const [textos, disparos, semRobo] = await Promise.all([robo(conta, 'textos'), robo(conta, 'disparos'), robo(conta, 'semRobo').catch(() => ({ numeros: [] }))]);
    const conteudo = [];
    if (imagem) conteudo.push({ type: 'image', source: { type: 'base64', media_type: imagem.mime, data: imagem.b64 } });
    conteudo.push({ type: 'text', text: `Últimas mensagens do grupo (mais antiga primeiro):\n${historico || '(nenhuma)'}\n\n` +
      (viva ? `(Existe uma proposta sua esperando confirmação: "${viva.resumo}". Se a mensagem nova ajusta essa proposta, faça uma proposta nova completa. Se ela só confirma, sem mudar nada, sem condição e sem deixar pra depois, use "confirmar".)\n\n` : '') +
      (video ? `(VÍDEO RECEBIDO: o cliente mandou um vídeo aqui no grupo há ${Math.round((agora() - video.quando) / 60e3)} min; dá pra usar em "propor_video".)\n\n` : '') +
      `Mensagem nova de ${msg.nome || 'cliente'}${msg.tipo === 'imagem' ? ' (mandou um print/imagem)' : msg.tipo === 'video' ? ' (mandou um VÍDEO)' : ''}:\n${texto || '(sem texto)'}` +
      (msg.citada && msg.citada.texto ? `\n\n(Respondendo a: "${msg.citada.texto.slice(0, 400)}")` : '') });
    const d = (await chamarIA({ model: MODELO, max_tokens: 2000, system: SISTEMA(conta, material(conta), dadosDoRobo(textos, disparos, semRobo)),
      messages: [{ role: 'user', content: conteudo }], tools: [FERRAMENTA], tool_choice: { type: 'tool', name: 'decisao' } })) || {};
    const limpa = s => String(s || '').replace(/\s*[—–]\s*/g, ', ').trim();

    if (d.acao === 'confirmar') return viva ? confirmar() : { acao: 'ignorar' };
    if (d.acao === 'propor_texto') {
      const f = (textos.fluxos || []).find(x => x.fluxo === d.fluxo);
      const m = f && (f.mensagens || []).find(x => String(x.id) === String(d.id));
      if (!m || !String(d.texto_novo || '').trim()) return { acao: 'escalar', resposta: 'Vou ver essa alteração com o dono e já te retorno.', recado: `Cliente pediu: "${texto.slice(0, 300)}" (a IA não achou a mensagem certa)` };
      const nova = { tipo: 'texto', conta, args: { fluxo: d.fluxo, id: m.id, texto: String(d.texto_novo).replace(/\r\n/g, '\n') }, resumo: limpa(d.resumo) || `Trocar a mensagem "${m.titulo || m.id}"`, quando: agora() };
      pendentes.set(chat, nova);
      return { acao: 'responder', resposta: textoProposta(nova, disparos) };
    }
    if (d.acao === 'propor_disparo') {
      const x = (disparos.disparos || []).find(y => y.id === String(d.id));
      const m = d.mudancas || {}, mud = {};
      if (m.hora && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.hora)) mud.hora = m.hora;
      if (typeof m.texto === 'string' && m.texto.trim()) mud.texto = m.texto.replace(/\r\n/g, '\n');
      if (typeof m.ativo === 'boolean') mud.ativo = m.ativo;
      if (Array.isArray(m.dias) && m.dias.length && m.dias.every(i => Number.isInteger(i) && i >= 0 && i <= 6)) mud.dias = [...new Set(m.dias)].sort();
      if (!x || !Object.keys(mud).length) return { acao: 'escalar', resposta: 'Vou ver essa alteração com o dono e já te retorno.', recado: `Cliente pediu: "${texto.slice(0, 300)}" (a IA não montou a alteração do disparo)` };
      const nova = { tipo: 'disparo', conta, args: { id: x.id, mudancas: mud }, resumo: limpa(d.resumo) || `Mudar o disparo das ${x.hora}`, quando: agora() };
      pendentes.set(chat, nova);
      return { acao: 'responder', resposta: textoProposta(nova, disparos) };
    }
    if (d.acao === 'propor_video') {
      const x = (disparos.disparos || []).find(y => y.id === String(d.id));
      if (!video) return { acao: 'responder', resposta: limpa(d.resposta) || 'Consigo sim! Me manda o vídeo novo aqui no grupo e me fala qual disparo ele substitui.' };
      if (!x) return { acao: 'responder', resposta: 'Recebi o vídeo! Ele substitui qual disparo?\n' + (disparos.disparos || []).filter(y => y.midia).map(y => `• ${y.hora}: ${String(y.texto || '').split('\n')[0].replace(/[*_]/g, '').slice(0, 50)}`).join('\n') };
      const nova = { tipo: 'video', conta, args: { id: x.id, video }, resumo: limpa(d.resumo) || `Trocar o vídeo do disparo das ${x.hora}`, quando: agora() };
      pendentes.set(chat, nova);
      return { acao: 'responder', resposta: textoProposta(nova, disparos) };
    }
    if (d.acao === 'propor_sem_robo') {
      const numeros = [...new Set((d.numeros || []).map(n => String(n).trim()).filter(n => n.replace(/\D/g, '').length >= 10))];
      if (!numeros.length) return { acao: 'responder', resposta: 'Consigo sim! Me manda os números com DDD, um por linha, que eu desligo o robô pra eles.' };
      const nova = { tipo: 'semRobo', conta, args: { numeros, remover: Boolean(d.remover) }, resumo: d.remover ? 'Religar o robô para números' : 'Desligar o robô para números', quando: agora() };
      pendentes.set(chat, nova);
      return { acao: 'responder', resposta: textoProposta(nova, disparos) };
    }
    if (d.acao === 'escalar') return { acao: 'escalar', resposta: limpa(d.resposta) || 'Vou ver isso com o dono e já te retorno.', recado: limpa(d.recado) || texto.slice(0, 200) };
    if (d.acao === 'responder' && limpa(d.resposta)) return { acao: 'responder', resposta: limpa(d.resposta) };
    return { acao: 'ignorar' };
  }

  const esperando = chat => Boolean(pendentes.get(chat) || doArquivo(chat));
  const ehSimOuNao = t => SIM.test(String(t).trim()) || NAO.test(String(t).trim()) || ATIVAR(String(t));
  const anotarVideo = m => videos.set(m.chat, { id: m.id, mime: /^video\/(mp4|quicktime)$/.test(m.mime) ? m.mime : 'video/mp4', quando: agora() });
  return { atender, pendentes, esperando, ehSimOuNao, anotarVideo };
}

module.exports = { criarCliente, dadosDoRobo, SIM, NAO };
