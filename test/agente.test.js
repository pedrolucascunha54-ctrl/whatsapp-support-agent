const test = require('node:test'), assert = require('node:assert');
const { criarAgente, AVISO_ESCALA, AVISO_AUDIO } = require('../src/agente');
const { soConversa, dentroDoHorario } = require('../src/logica');
const { lerJson } = require('../src/ia');

const G = '111@g.us', DONO = '900@lid', ROBO = '500@lid', COMPRADOR = '777@lid';
const cfg = { grupo: G, dono: [DONO, '5535900@s.whatsapp.net'], robo: [ROBO], recados: '5535900', horario: '24h', porHora: 3, esperaDono: 0, esperaMencao: 0, responderPrivado: true };
let n = 0;
const msg = ({ chat = G, autor = COMPRADOR, texto = '', fromMe = false, extra = {}, alt } = {}) => ({ event: 'messages.upsert', data: {
  key: { id: 'M' + (++n), remoteJid: chat, fromMe, participant: chat.endsWith('@g.us') ? autor : undefined, participantAlt: alt },
  pushName: 'Ana', message: Object.keys(extra).length ? extra : { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) } });

function montar(decisao, opts = {}) {
  const env = [], logs = [], chamadas = [], fortes = [], aprendidos = [];
  const ia = { decidir: async a => { chamadas.push(a); if (decisao instanceof Error) throw decisao; return decisao; },
    decidirForte: async a => { fortes.push(a); if (opts.forte instanceof Error) throw opts.forte; return opts.forte || { acao: 'escalar', resposta: '', recado: '' }; } };
  const evo = { enviar: async (para, texto, citar) => { env.push({ para, texto, citou: citar && citar.id }); return 'R' + env.length; }, baixar: async () => 'BASE64' };
  const membros = { perfilDe: async autor => { for (const a of autor) if (opts.membros && opts.membros[a]) return opts.membros[a]; return null; } };
  const ag = criarAgente({ ...cfg, ...opts.cfg }, { ia, evo, membros, log: o => logs.push(o), esperar: opts.esperar || (async () => {}),
    agora: opts.agora, aprender: async a => { aprendidos.push(a); } });
  return { ag, env, logs, chamadas, fortes, aprendidos };
}

test('responde dúvida de instalação citando a mensagem', async () => {
  const t = montar({ acao: 'responder', resposta: 'Fecha e abre o Terminal de novo.', recado: '' });
  await t.ag.tratar(msg({ texto: 'deu node não é reconhecido, e agora?' }));
  assert.equal(t.env.length, 1); assert.equal(t.env[0].para, G); assert.ok(t.env[0].citou);
});

test('obrigado e bom dia nem chamam a IA', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' });
  await t.ag.tratar(msg({ texto: 'obrigado!!' })); await t.ag.tratar(msg({ texto: 'Bom dia pessoal' }));
  assert.equal(t.chamadas.length, 0); assert.equal(t.env.length, 0);
});

test('IA manda ignorar: fica quieto', async () => {
  const t = montar({ acao: 'ignorar', resposta: '' });
  await t.ag.tratar(msg({ texto: 'hoje o robô chamou 10 empresas, muito bom' }));
  assert.equal(t.chamadas.length, 1); assert.equal(t.env.length, 0);
});

test('reembolso: avisa no grupo e manda recado no privado do dono', async () => {
  const t = montar({ acao: 'escalar', resposta: '', recado: 'quer reembolso' });
  await t.ag.tratar(msg({ texto: 'quero meu dinheiro de volta', alt: '5531988887777@s.whatsapp.net' }));
  assert.equal(t.env.length, 2); assert.equal(t.env[0].texto, AVISO_ESCALA);
  assert.equal(t.env[1].para, '5535900'); assert.match(t.env[1].texto, /5531988887777/); assert.match(t.env[1].texto, /quer reembolso/);
});

test('se o dono responder durante a espera, o agente fica quieto', async () => {
  let t;
  t = montar({ acao: 'responder', resposta: 'x' }, { esperar: async () => { await new Promise(r => setTimeout(r, 5)); await t.ag.tratar(msg({ autor: DONO, texto: 'já te ajudo' })); } });
  await t.ag.tratar(msg({ texto: 'como ligo a agenda?' }));
  assert.equal(t.env.length, 0); assert.ok(t.logs.some(l => l.acao === 'dono-respondeu'));
});

test('print de erro: baixa a imagem e manda pra IA', async () => {
  const t = montar({ acao: 'responder', resposta: 'Esse erro é o login, digita claude de novo.' });
  await t.ag.tratar(msg({ extra: { imageMessage: { mimetype: 'image/png', caption: 'olha isso' } } }));
  assert.equal(t.chamadas[0].imagem.b64, 'BASE64'); assert.equal(t.env.length, 1);
});

test('ignora outros grupos, leads no privado e as próprias mensagens', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' });
  await t.ag.tratar(msg({ chat: '222@g.us', texto: 'ingresso tem ainda?' }));
  await t.ag.tratar(msg({ chat: '5531999@s.whatsapp.net', texto: 'quanto custa o site?' }));
  await t.ag.tratar(msg({ texto: 'resposta do robô?', fromMe: true }));
  assert.equal(t.chamadas.length, 0); assert.equal(t.env.length, 0);
});

test('a mesma mensagem duas vezes responde uma vez só', async () => {
  const t = montar({ acao: 'responder', resposta: 'ok' });
  const m = msg({ texto: 'onde baixo o zip?' });
  await t.ag.tratar(m); await t.ag.tratar(m);
  assert.equal(t.env.length, 1);
});

test('teto por hora', async () => {
  const t = montar({ acao: 'responder', resposta: 'ok' });
  for (let i = 0; i < 5; i++) await t.ag.tratar(msg({ texto: 'pergunta ' + i + '?' }));
  assert.equal(t.env.length, 3); assert.ok(t.logs.some(l => l.acao === 'limite'));
});

test('áudio: pede pra escrever', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' });
  await t.ag.tratar(msg({ extra: { audioMessage: { seconds: 10 } } }));
  assert.equal(t.env[0].texto, AVISO_AUDIO); assert.equal(t.chamadas.length, 0);
});

test('IA fora do ar: escala pro dono', async () => {
  const t = montar(new Error('IA 529'));
  await t.ag.tratar(msg({ texto: 'meu escritório não abre, ajuda?' }));
  assert.equal(t.env.length, 2); assert.equal(t.env[1].para, '5535900');
});

test('comandos do dono no privado: pausar e voltar', async () => {
  const t = montar({ acao: 'responder', resposta: 'ok' });
  await t.ag.tratar(msg({ chat: DONO, texto: 'pausar suporte' }));
  await t.ag.tratar(msg({ texto: 'dúvida?' }));
  assert.equal(t.chamadas.length, 0);
  await t.ag.tratar(msg({ chat: DONO, texto: 'voltar suporte' }));
  await t.ag.tratar(msg({ texto: 'outra dúvida?' }));
  assert.equal(t.chamadas.length, 1);
});

test('fora do horário vai pra fila', async () => {
  const ag = criarAgente({ ...cfg, horario: '3-3' }, { ia: { decidir: async () => ({ acao: 'responder', resposta: 'ok' }) }, evo: { enviar: async () => 'x' }, log: () => {}, esperar: async () => {} });
  await ag.tratar(msg({ texto: 'pergunta de madrugada?' }));
  assert.equal(ag.estado().fila, 1);
});

test('boas-vindas pra quem entra no grupo', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' });
  await t.ag.tratar({ event: 'group-participants.update', data: { id: G, action: 'add', participants: ['123@lid'] } });
  await t.ag.tratar({ event: 'group-participants.update', data: { id: '222@g.us', action: 'add', participants: ['123@lid'] } });
  assert.equal(t.env.length, 1); assert.match(t.env[0].texto, /bem-vindo/i);
});

test('regras puras', () => {
  assert.ok(soConversa('valeu demais')); assert.ok(!soConversa('valeu, mas como ligo?'));
  assert.ok(dentroDoHorario('24h')); assert.ok(!dentroDoHorario('3-3'));
  assert.deepEqual(lerJson('```json\n{"acao":"responder","resposta":"Abre — o terminal"}\n```'), { acao: 'responder', resposta: 'Abre, o terminal', recado: '', motivo: '' });
});

test('resposta não começa com oi nem com o nome da pessoa', () => {
  const { semSaudacao } = require('../src/ia');
  assert.equal(semSaudacao('Oi, Marcos! Abre o Abrir Escritorio de novo.', 'Marcos Silva'), 'Abre o Abrir Escritorio de novo.');
  assert.equal(semSaudacao('Olá Ana, me manda um print.', 'Ana'), 'Me manda um print.');
  assert.equal(semSaudacao('Marcos, é só clicar em Nova conversa.', 'Marcos'), 'É só clicar em Nova conversa.');
  assert.equal(semSaudacao('Bom dia! O painel fica em http://127.0.0.1:4747', 'Ju'), 'O painel fica em http://127.0.0.1:4747');
  assert.equal(semSaudacao('Abre o Chrome e tenta de novo.', 'Marcos'), 'Abre o Chrome e tenta de novo.');
  assert.equal(semSaudacao('Opa', 'Marcos'), 'Opa');
});

test('no número do dono: separa o eco do agente do que o dono digita', async () => {
  let t;
  t = montar({ acao: 'responder', resposta: 'Fecha e abre o Terminal.' }, { cfg: { mesmoNumero: true } });
  await t.ag.tratar(msg({ texto: 'node não é reconhecido?' }));
  assert.equal(t.env.length, 1);
  await t.ag.tratar(msg({ texto: 'Fecha e abre o Terminal.', fromMe: true, autor: DONO })); // eco do agente: não conta como dono
  t = montar({ acao: 'responder', resposta: 'x' }, { cfg: { mesmoNumero: true }, esperar: async () => { await new Promise(r => setTimeout(r, 5)); await t.ag.tratar(msg({ autor: DONO, fromMe: true, texto: 'deixa que eu vejo' })); } });
  await t.ag.tratar(msg({ texto: 'como ligo a agenda?' }));
  assert.equal(t.env.length, 0); assert.ok(t.logs.some(l => l.acao === 'dono-respondeu'));
});

test('no número do dono: comandos na conversa com ele mesmo', async () => {
  const t = montar({ acao: 'responder', resposta: 'ok' }, { cfg: { mesmoNumero: true } });
  await t.ag.tratar(msg({ chat: DONO, fromMe: true, texto: 'pausar suporte' }));
  await t.ag.tratar(msg({ chat: '5531999@s.whatsapp.net', fromMe: true, texto: 'voltar suporte' })); // conversa com outra pessoa: não é comando
  await t.ag.tratar(msg({ texto: 'dúvida?' }));
  assert.equal(t.chamadas.length, 0);
  await t.ag.tratar(msg({ chat: DONO, fromMe: true, texto: 'voltar suporte' }));
  await t.ag.tratar(msg({ texto: 'outra dúvida?' }));
  assert.equal(t.chamadas.length, 1);
});

// ---- 2 grupos + privado ----
const GA = '333@g.us', ALUNO = '5531888@s.whatsapp.net';
const cfg2 = { mesmoNumero: true, esperaPrivado: 0, grupos: new Map([[G, 'compradores'], [GA, 'alunos']]) };

test('grupo dos alunos: chama a IA com perfil alunos e responde lá', async () => {
  const t = montar({ acao: 'responder', resposta: 'No Flow você anima a imagem.' }, { cfg: cfg2 });
  await t.ag.tratar(msg({ chat: GA, texto: 'como animo a imagem?' }));
  assert.equal(t.chamadas[0].perfil, 'alunos'); assert.equal(t.chamadas[0].privado, false);
  assert.equal(t.env[0].para, GA);
});

test('privado de membro: responde no próprio chat, sem citar', async () => {
  const t = montar({ acao: 'responder', resposta: 'É R$ 97 por mês.' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'quanto custa o robô?' }));
  assert.equal(t.chamadas[0].privado, true); assert.equal(t.chamadas[0].perfil, 'alunos');
  assert.equal(t.env.length, 1); assert.equal(t.env[0].para, ALUNO); assert.equal(t.env[0].citou, undefined);
});

test('privado de quem não é membro: nem chama a IA', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' }, { cfg: cfg2 });
  await t.ag.tratar(msg({ chat: '5531777@s.whatsapp.net', texto: 'filho, vem almoçar?' }));
  assert.equal(t.chamadas.length, 0); assert.equal(t.env.length, 0); assert.ok(t.logs.some(l => l.acao === 'nao-membro'));
});

test('dono digitando no privado do aluno durante a espera: fica quieto', async () => {
  let t;
  t = montar({ acao: 'responder', resposta: 'x' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' },
    esperar: async () => { await new Promise(r => setTimeout(r, 5)); await t.ag.tratar(msg({ chat: ALUNO, fromMe: true, texto: 'te explico já' })); } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'como funciona o painel?' }));
  assert.equal(t.env.length, 0); assert.ok(t.logs.some(l => l.acao === 'dono-respondeu'));
});

test('eco do agente no privado não conta como dono', async () => {
  const t = montar({ acao: 'responder', resposta: 'Entra no painel e lê o QR.' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'como conecto o whats?' }));
  await t.ag.tratar(msg({ chat: ALUNO, fromMe: true, texto: 'Entra no painel e lê o QR.' }));
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'e depois?' }));
  assert.equal(t.env.length, 2);
});

test('dono respondendo num grupo não silencia o outro', async () => {
  let t;
  t = montar({ acao: 'responder', resposta: 'ok' }, { cfg: cfg2,
    esperar: async () => { await new Promise(r => setTimeout(r, 5)); await t.ag.tratar(msg({ chat: G, autor: DONO, fromMe: true, texto: 'pessoal, atualizei o zip' })); } });
  await t.ag.tratar(msg({ chat: GA, texto: 'qual plano do claude preciso?' }));
  assert.equal(t.env.length, 1); assert.equal(t.env[0].para, GA);
});

test('boas-vindas dos alunos é a deles', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' }, { cfg: cfg2 });
  await t.ag.tratar({ event: 'group-participants.update', data: { id: GA, action: 'add', participants: ['123@lid'] } });
  assert.equal(t.env.length, 1); assert.equal(t.env[0].para, GA); assert.doesNotMatch(t.env[0].texto, /Robô Vendedor/);
});

// ---- modelo forte + aprendizado ----
test('não sabe: o modelo forte responde', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2, forte: { acao: 'responder', resposta: 'No Flow, use o modo Frames.', recado: '' } });
  await t.ag.tratar(msg({ chat: GA, texto: 'como faço transição no flow?' }));
  assert.equal(t.fortes.length, 1); assert.equal(t.fortes[0].perfil, 'alunos');
  assert.equal(t.env.length, 1); assert.equal(t.env[0].texto, 'No Flow, use o modo Frames.');
  assert.ok(t.logs.some(l => l.acao === 'forte'));
});

test('assunto sensível não passa pelo modelo forte', async () => {
  const t = montar({ acao: 'escalar', motivo: 'sensivel', resposta: '', recado: 'reembolso' }, { cfg: cfg2, forte: { acao: 'responder', resposta: 'x' } });
  await t.ag.tratar(msg({ chat: GA, texto: 'quero reembolso' }));
  assert.equal(t.fortes.length, 0); assert.equal(t.env.length, 2); assert.equal(t.env[0].texto, AVISO_ESCALA);
});

test('modelo forte fora do ar: escala pro dono', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2, forte: new Error('529') });
  await t.ag.tratar(msg({ chat: GA, texto: 'dúvida difícil?' }));
  assert.equal(t.env.length, 2); assert.equal(t.env[0].texto, AVISO_ESCALA); assert.equal(t.env[1].para, '5535900');
});

test('dono responde a pergunta escalada: o agente aprende', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2 });
  const perg = msg({ chat: GA, texto: 'tem certificado no curso?' });
  await t.ag.tratar(perg);
  await t.ag.tratar(msg({ chat: GA, autor: DONO, fromMe: true, extra: { extendedTextMessage: { text: 'Tem sim, sai no fim do módulo 5.', contextInfo: { stanzaId: perg.data.key.id, participant: COMPRADOR } } } }));
  assert.deepEqual(t.aprendidos, [{ perfil: 'alunos', pergunta: 'tem certificado no curso?', resposta: 'Tem sim, sai no fim do módulo 5.' }]);
  await t.ag.tratar(msg({ chat: GA, autor: DONO, fromMe: true, texto: 'outra coisa' }));
  assert.equal(t.aprendidos.length, 1);
});

test('resposta do dono depois de 25 h não vira aprendizado', async () => {
  let agora = Date.now();
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2, agora: () => agora });
  await t.ag.tratar(msg({ chat: GA, texto: 'tem certificado?' }));
  agora += 25 * 3600e3;
  await t.ag.tratar(msg({ chat: GA, autor: DONO, fromMe: true, texto: 'tem sim' }));
  assert.equal(t.aprendidos.length, 0);
});

test('eco do aviso do agente não vira aprendizado', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2 });
  await t.ag.tratar(msg({ chat: GA, texto: 'tem certificado?' }));
  await t.ag.tratar(msg({ chat: GA, autor: DONO, fromMe: true, texto: AVISO_ESCALA }));
  assert.equal(t.aprendidos.length, 0);
});

// ---- correções da revisão ----
test('status de membro (status@broadcast) nunca é respondido', async () => {
  const t = montar({ acao: 'escalar', motivo: 'sensivel', resposta: '', recado: 'x' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' } });
  await t.ag.tratar({ event: 'messages.upsert', data: { key: { id: 'S1', remoteJid: 'status@broadcast', fromMe: false, participant: ALUNO }, pushName: 'Ana', message: { conversation: 'quero reembolso' } } });
  assert.equal(t.env.length, 0); assert.equal(t.chamadas.length, 0);
});

test('escalada sensível não vira aprendizado', async () => {
  const t = montar({ acao: 'escalar', motivo: 'sensivel', resposta: '', recado: 'reembolso' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'quero reembolso do meu plano' }));
  await t.ag.tratar(msg({ chat: ALUNO, fromMe: true, texto: 'já te devolvi os R$297 via pix' }));
  assert.equal(t.aprendidos.length, 0);
});

test('no grupo, só aprende se o dono citar a pergunta', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2 });
  await t.ag.tratar(msg({ chat: GA, texto: 'tem certificado?' }));
  await t.ag.tratar(msg({ chat: GA, autor: DONO, fromMe: true, texto: 'bom dia pessoal, aula nova no ar' }));
  assert.equal(t.aprendidos.length, 0);
});

test('no privado, a resposta seguinte do dono vira aprendizado', async () => {
  const t = montar({ acao: 'escalar', motivo: 'nao_sei', resposta: '', recado: 'x' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'tem certificado?' }));
  await t.ag.tratar(msg({ chat: ALUNO, fromMe: true, texto: 'Tem sim, no fim do curso.' }));
  assert.equal(t.aprendidos.length, 1); assert.equal(t.aprendidos[0].resposta, 'Tem sim, no fim do curso.');
});

test('dono digitando no privado do aluno com o próprio número no participant não vira comando', async () => {
  let t;
  t = montar({ acao: 'responder', resposta: 'x' }, { cfg: cfg2, membros: { [ALUNO]: 'alunos' },
    esperar: async () => { await new Promise(r => setTimeout(r, 5)); await t.ag.tratar({ event: 'messages.upsert', data: { key: { id: 'P9', remoteJid: ALUNO, fromMe: true, senderPn: '5535900@s.whatsapp.net' }, message: { conversation: 'deixa comigo' } } }); } });
  await t.ag.tratar(msg({ chat: ALUNO, texto: 'como funciona o painel?' }));
  assert.equal(t.env.length, 0); assert.ok(t.logs.some(l => l.acao === 'dono-respondeu'));
});

test('privado desligado: membro escreve no privado e o agente fica quieto', async () => {
  const t = montar({ acao: 'responder', resposta: 'x' }, { membros: { [COMPRADOR]: 'compradores' }, cfg: { responderPrivado: false } });
  await t.ag.tratar(msg({ chat: COMPRADOR, texto: 'como instalo o robô?' }));
  assert.equal(t.chamadas.length, 0); assert.equal(t.env.length, 0);
  assert.equal(t.logs.at(-1).acao, 'privado-desligado');
});
