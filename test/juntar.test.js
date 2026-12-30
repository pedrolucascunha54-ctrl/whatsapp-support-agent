'use strict';
const test = require('node:test'), assert = require('node:assert');
const { criarAgente } = require('../src/agente');
const G = '1@g.us';
const msg = (id, texto, extra = {}) => ({ event: 'messages.upsert', data: { key: { remoteJid: G, id, fromMe: false, participant: '55@s.whatsapp.net' }, pushName: 'Gi', messageTimestamp: 1, message: extra.message || { conversation: texto } } });
function montar({ pendente = false, silenciado } = {}) {
  let t = 0; const esperas = [], chamadas = [], enviados = [], videos = [];
  const esperar = ms => new Promise(r => esperas.push({ em: t + ms, r }));
  const ag = criarAgente({ grupos: new Map([[G, 'conta5']]), dono: [], robo: [], recados: 'p', esperaCliente: 45e3, esperaSim: 10e3, silenciado }, {
    ia: {}, evo: { enviar: async (c, x) => { enviados.push(x); return 'e' + enviados.length; }, baixar: async id => { chamadas.push('baixou ' + id); return 'x'; } }, esperar, agora: () => t,
    cliente: { atender: async a => { chamadas.push(a.msg.texto); return { acao: 'responder', resposta: 'ok' }; }, esperando: () => pendente, ehSimOuNao: x => /^sim$/i.test(x), anotarVideo: m => videos.push(m.id) } });
  const andar = async ms => { const fim = t + ms; for (;;) { await new Promise(r => setImmediate(r)); const p = esperas.filter(e => e.em <= fim).sort((a, b) => a.em - b.em)[0]; if (!p) break; esperas.splice(esperas.indexOf(p), 1); t = p.em; p.r(); } t = fim; for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
  return { ag, andar, chamadas, enviados, videos };
}
test('junta mensagens seguidas e responde uma vez só', async () => {
  const m = montar(); m.ag.tratar(msg('a', 'um')); await m.andar(30e3); m.ag.tratar(msg('b', 'dois')); await m.andar(30e3);
  assert.equal(m.chamadas.length, 0); await m.andar(20e3); assert.deepEqual(m.chamadas, ['um\n\ndois']); assert.equal(m.enviados.length, 1);
});
test('"não me responda até eu terminar" segura até ela avisar', async () => {
  const m = montar(); m.ag.tratar(msg('a', 'Eu vou mandar o fluxo novamente, não me responda até eu falar que terminei a linha de raciocínio, ok?')); await m.andar(200e3);
  m.ag.tratar(msg('b', 'manda isso')); await m.andar(300e3); assert.equal(m.enviados.length, 0);
  m.ag.tratar(msg('c', 'Terminei')); await m.andar(50e3); assert.equal(m.enviados.length, 1); assert.match(m.chamadas[0], /manda isso\n\nTerminei/);
});
test('segurado e a pessoa sumiu: responde depois de 30 min', async () => {
  const m = montar(); m.ag.tratar(msg('a', 'Espera, eu não terminei')); await m.andar(29 * 60e3); assert.equal(m.enviados.length, 0); await m.andar(3 * 60e3); assert.equal(m.enviados.length, 1);
});
test('"sim" de proposta responde rápido', async () => { const m = montar({ pendente: true }); m.ag.tratar(msg('a', 'Sim')); await m.andar(11e3); assert.deepEqual(m.chamadas, ['Sim']); });
test('"não responda isso para o cliente" não segura', async () => { const m = montar(); m.ag.tratar(msg('a', 'Não responda isso para o cliente. "Ótimo!"')); await m.andar(46e3); assert.equal(m.enviados.length, 1); });
test('grupo silenciado: fica quieto', async () => { const m = montar({ silenciado: () => true }); m.ag.tratar(msg('a', 'oi, muda isso')); await m.andar(60e3); assert.equal(m.enviados.length, 0); });
