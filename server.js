// Servidor do agente de pós-venda: webhook da Evolution (instância do número do robô) -> agente.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { criarAgente } = require('./src/agente');
const { lista, lerGrupos, blocoAprendido } = require('./src/logica');
const { criarMembros } = require('./src/membros');
const ia = require('./src/ia');
const { criarCliente } = require('./src/cliente');

const E = process.env;
const EVO_URL = (E.EVOLUTION_URL || 'http://evolution-api:8080').replace(/\/$/, '');
const INSTANCIA = E.EVOLUTION_INSTANCIA || 'sdr';
const LOG = E.ARQUIVO_LOG || path.join(__dirname, 'dados', 'log.jsonl');
const APRENDIDO = E.ARQUIVO_APRENDIDO || path.join(path.dirname(LOG), 'aprendido.md');
E.ARQUIVO_APRENDIDO = APRENDIDO; // a IA lê o mesmo arquivo
fs.mkdirSync(path.dirname(LOG), { recursive: true });

const cfg = {
  grupo: E.GRUPO_JID,
  grupos: lerGrupos(E.GRUPOS, E.GRUPO_JID),
  dono: lista(E.DONO_IDS),
  robo: lista(E.ROBO_IDS),
  recados: E.RECADOS_PARA,
  horario: E.HORARIO || '24h',
  responderPrivado: E.RESPONDER_PRIVADO === '1', // desligado: só responde nos grupos
  mesmoNumero: E.MESMO_NUMERO === '1', // o agente roda no WhatsApp do próprio dono
  porHora: Number(E.RESPOSTAS_POR_HORA || 20),
  esperaDono: Number(E.ESPERA_DONO_SEG || 120) * 1000,
  esperaPrivado: Number(E.ESPERA_PRIVADO_SEG || 90) * 1000,
  esperaMencao: Number(E.ESPERA_MENCAO_SEG || 15) * 1000,
  esperaCliente: Number(E.ESPERA_CLIENTE_SEG || 45) * 1000,
  // dados/silencio.json { "<grupo>": <ms até quando> }: a equipe está respondendo na mão, o assistente fica quieto
  silenciado: chat => { try { return Number(JSON.parse(require('fs').readFileSync('/dados/silencio.json', 'utf8'))[chat]) > Date.now(); } catch { return false; } },
};
if (!cfg.grupos.size || !cfg.recados) { console.error('falta configurar GRUPOS (ou GRUPO_JID) e RECADOS_PARA'); process.exit(1); }

const evoFetch = async (rota, corpo) => {
  const r = await fetch(`${EVO_URL}${rota}/${INSTANCIA}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: E.EVOLUTION_KEY }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error('Evolution ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
};
const evo = {
  async enviar(para, texto, citar, mencionar) {
    const corpo = { number: para, text: texto, delay: 1200 };
    if (citar) corpo.quoted = { key: { id: citar.id, remoteJid: citar.chat, fromMe: false, participant: citar.autor[0] }, message: { conversation: citar.texto || ' ' } };
    if (mencionar && mencionar.length) corpo.mentioned = mencionar;
    const j = await evoFetch('/message/sendText', corpo);
    return j && j.key && j.key.id;
  },
  async baixar(id, max = 7e6) {
    const j = await evoFetch('/chat/getBase64FromMediaMessage', { message: { key: { id } }, convertToMp4: false });
    if (!j.base64) throw new Error('arquivo veio vazio');
    if (j.base64.length > max) throw new Error('arquivo grande demais');
    return j.base64;
  },
};
// Lista de membros de um grupo (para o privado).
async function buscarMembros(jid) {
  const r = await fetch(`${EVO_URL}/group/participants/${INSTANCIA}?groupJid=${encodeURIComponent(jid)}`, { headers: { apikey: E.EVOLUTION_KEY } });
  if (!r.ok) throw new Error('Evolution ' + r.status);
  return (await r.json()).participants || [];
}
const membros = criarMembros({ grupos: cfg.grupos, buscar: buscarMembros });

// Pergunta que o agente não soube + resposta do dono: entra no material dali em diante.
const aprender = ({ perfil, pergunta, resposta }) => fs.promises.appendFile(APRENDIDO,
  blocoAprendido({ perfil, pergunta, resposta, quando: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) }));

const log = o => fs.appendFile(LOG, JSON.stringify({ quando: new Date().toISOString(), ...o }) + '\n', () => {});

// Grupos de cliente da plataforma (GRUPOS com perfil conta<N>): o assistente lê e altera o robô pela entrada /interno/api
async function robo(conta, acao, extra = {}) {
  const r = await fetch(`${(E.ROBO_URL || 'http://localhost:3000').replace(/\/$/, '')}/interno/api`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-segredo': E.ROBO_SEGREDO || '' },
    body: JSON.stringify({ conta, acao, ...extra }), signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'robô ' + r.status);
  return j;
}
async function chamarIA(corpo) {
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error('IA ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  const uso = (j.content || []).find(c => c.type === 'tool_use');
  if (!uso) throw new Error('IA não devolveu decisão');
  return uso.input;
}
const cliente = criarCliente({ arquivoPendentes: path.join(path.dirname(LOG), 'pendentes.json'), robo, chamarIA, log, baixar: (id) => evo.baixar(id, 21e6) }); // vídeo até ~15 MB (limite do robô)

const agente = criarAgente(cfg, { ia, evo, log, membros, aprender, cliente });
setInterval(() => agente.andarFila().catch(e => log({ acao: 'erro-fila', erro: e.message })), 5 * 60e3);

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/saude') { res.writeHead(200); return res.end(JSON.stringify(agente.estado())); }
  if (req.method !== 'POST' || !E.SEGREDO || !req.url.startsWith('/webhook/' + E.SEGREDO)) { res.writeHead(404); return res.end(); }
  const partes = []; req.on('data', c => partes.push(c));
  req.on('end', () => {
    res.writeHead(200); res.end('ok');
    let corpo; try { corpo = JSON.parse(Buffer.concat(partes)); } catch { return; }
    agente.tratar(corpo).catch(e => log({ acao: 'erro', erro: String(e.message).slice(0, 200) }));
  });
}).listen(3400, () => console.log('posvenda na porta 3400, grupos', [...cfg.grupos].map(([j, p]) => p + '=' + j).join(' '), 'horário', cfg.horario));
