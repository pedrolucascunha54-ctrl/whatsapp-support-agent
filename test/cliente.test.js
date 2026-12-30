'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarCliente, SIM } = require('../src/cliente');

function montar(decisoes, extra = {}) {
  const chamadas = [];
  const robo = async (conta, acao, extra) => {
    chamadas.push({ conta, acao, ...extra });
    if (acao === 'textos') return { fluxos: [{ fluxo: 'loja', nome: 'LOJA', mensagens: [{ id: 1014, titulo: 'Pede o comprovante', texto: 'Me manda o comprovante 📦' }] }] };
    if (acao === 'disparos') return { disparos: [{ id: 'abc', hora: '20:00', dias: [0, 1, 2, 3, 4, 5, 6], ativo: true, texto: 'Cuidado com golpes', grupo: 'Peptídeos' }, { id: 'vid7', hora: '07:00', dias: [0, 1, 2, 3, 4, 5, 6], ativo: true, texto: '🦂 BOM DIA!', grupo: 'Peptídeos', midia: 'Minhas-Compras.mp4' }] };
    return { ok: true };
  };
  const ia = [];
  const chamarIA = async (corpo) => { ia.push(corpo); return decisoes.shift(); };
  const c = criarCliente({ robo, chamarIA, ...extra });
  const msg = (texto) => ({ chat: 'g@g.us', texto, nome: 'Nathan', tipo: 'texto' });
  return { c, chamadas, ia, msg, aplicou: () => chamadas.filter((x) => !['textos', 'disparos', 'semRobo'].includes(x.acao)) };
}

test('troca de texto: propõe, mostra como fica e só aplica depois do sim', async () => {
  const { c, msg, aplicou, ia } = montar([{ acao: 'propor_texto', fluxo: 'loja', id: '1014', texto_novo: 'Assim que pagar, me manda o comprovante 📦', resumo: 'Trocar a mensagem do comprovante' }]);
  const r = await c.atender({ msg: msg('muda a mensagem do comprovante pra: Assim que pagar, me manda o comprovante'), conta: '5' });
  assert.equal(r.acao, 'responder');
  assert.match(r.resposta, /Assim que pagar, me manda o comprovante 📦/);
  assert.match(r.resposta, /Responde \*sim\*/);
  assert.match(ia[0].system, /\[id 1014\] bloco "Pede o comprovante"/, 'a IA vê os textos atuais');
  assert.equal(aplicou().length, 0, 'não aplica antes do sim');
  const s = await c.atender({ msg: msg('Sim'), conta: '5' });
  assert.match(s.resposta, /alterado/);
  assert.deepEqual(aplicou(), [{ conta: '5', acao: 'trocarTexto', fluxo: 'loja', id: 1014, texto: 'Assim que pagar, me manda o comprovante 📦' }]);
});

test('disparo: muda horário só com o sim; "não" cancela', async () => {
  const { c, msg, aplicou } = montar([
    { acao: 'propor_disparo', id: 'abc', mudancas: { hora: '21:00' }, resumo: 'Disparo das 20h passa pras 21h' },
    { acao: 'propor_disparo', id: 'abc', mudancas: { ativo: false }, resumo: 'Pausar o aviso de golpe' },
  ]);
  const r = await c.atender({ msg: msg('passa o aviso de golpe pras 21h'), conta: '5' });
  assert.match(r.resposta, /20:00 ➜ 21:00/);
  assert.match((await c.atender({ msg: msg('não, deixa assim'), conta: '5' })).resposta, /não mudei/);
  assert.equal(aplicou().length, 0);
  await c.atender({ msg: msg('pausa o aviso de golpe'), conta: '5' });
  await c.atender({ msg: msg('pode'), conta: '5' });
  assert.deepEqual(aplicou(), [{ conta: '5', acao: 'alterarDisparo', id: 'abc', mudancas: { ativo: false } }]);
});

test('id inventado pela IA vira recado pro dono, nunca alteração', async () => {
  const { c, msg, aplicou } = montar([{ acao: 'propor_texto', fluxo: 'loja', id: '999', texto_novo: 'x' }]);
  const r = await c.atender({ msg: msg('troca a mensagem do frete'), conta: '5' });
  assert.equal(r.acao, 'escalar');
  await c.atender({ msg: msg('sim'), conta: '5' });
  assert.equal(aplicou().length, 0);
});

test('"sim" sem proposta pendente vai pra IA (não aplica nada)', async () => {
  const { c, msg, aplicou } = montar([{ acao: 'ignorar' }]);
  assert.equal((await c.atender({ msg: msg('sim'), conta: '5' })).acao, 'ignorar');
  assert.equal(aplicou().length, 0);
});

test('reconhece confirmações comuns', () => {
  for (const t of ['sim', 'Sim!', 'pode', 'pode sim', 'confirmo', 'ok', 'isso', 'beleza 👍']) assert.ok(SIM.test(t), t);
  for (const t of ['sim, mas muda o emoji', 'não', 'pode trocar o horário também?']) assert.ok(!SIM.test(t), t);
});

test('desligar o robô para números: propõe com a lista e só aplica no sim', async () => {
  const { c, msg, aplicou } = montar([{ acao: 'propor_sem_robo', numeros: ['11 98888-7777', '(31) 97777-6666', '123'] }]);
  const r = await c.atender({ msg: msg('desliga o robô pra esses: 11 98888-7777 e (31) 97777-6666'), conta: '5' });
  assert.match(r.resposta, /desligar\* o robô/);
  assert.match(r.resposta, /11 98888-7777/);
  assert.doesNotMatch(r.resposta, /• 123/, 'número curto demais fica de fora');
  assert.equal(aplicou().length, 0);
  await c.atender({ msg: msg('sim'), conta: '5' });
  assert.deepEqual(aplicou(), [{ conta: '5', acao: 'semRoboAdicionar', numeros: ['11 98888-7777', '(31) 97777-6666'] }]);
});

test('vídeo: guarda o vídeo do grupo, propõe trocar no disparo e só baixa/aplica no sim', async () => {
  const baixados = [];
  const { c, msg, aplicou, ia } = montar([
    { acao: 'propor_video', id: 'vid7', resumo: 'Trocar o vídeo das 7h' },
  ], { baixar: async (id) => { baixados.push(id); return 'QUJD'; } });
  const r = await c.atender({ msg: { chat: 'g@g.us', id: 'V1', tipo: 'video', mime: 'video/mp4', texto: 'troca o vídeo das 7h por esse', nome: 'Gi' }, conta: '5' });
  assert.match(ia[0].messages[0].content.at(-1).text, /VÍDEO RECEBIDO/);
  assert.match(r.resposta, /07:00/);
  assert.equal(baixados.length, 0, 'não baixa antes do sim');
  await c.atender({ msg: msg('sim'), conta: '5' });
  assert.deepEqual(baixados, ['V1']);
  assert.deepEqual(aplicou(), [{ conta: '5', acao: 'alterarDisparo', id: 'vid7', mudancas: { midia: { dados: 'data:video/mp4;base64,QUJD', nome: 'video-novo.mp4' } } }]);
});

test('vídeo: pediu troca sem mandar o vídeo = pede o vídeo, não propõe', async () => {
  const { c, msg, aplicou } = montar([{ acao: 'propor_video', id: 'vid7' }], { baixar: async () => 'x' });
  const r = await c.atender({ msg: msg('quero trocar o vídeo das 7h'), conta: '5' });
  assert.match(r.resposta, /manda o vídeo/i);
  await c.atender({ msg: msg('sim'), conta: '5' });
  assert.equal(aplicou().length, 0);
});
