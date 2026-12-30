// Regras puras do agente de pós-venda (sem rede): entender o webhook, decidir se vale olhar a mensagem.
'use strict';

const lista = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);

// "jid:perfil,jid:perfil" -> Map. O GRUPO_JID antigo entra como compradores se não estiver na lista.
function lerGrupos(texto, grupoAntigo) {
  const g = new Map();
  for (const item of lista(texto)) { const i = item.lastIndexOf(':'); if (i > 0) g.set(item.slice(0, i).trim(), item.slice(i + 1).trim()); }
  if (grupoAntigo && !g.has(grupoAntigo)) g.set(grupoAntigo, 'compradores');
  return g;
}

// Transforma o corpo do webhook da Evolution numa mensagem simples, ou null.
function extrair(corpo) {
  if (!corpo || !/messages[._]upsert/i.test(corpo.event || '')) return null;
  const d = corpo.data || {}, k = d.key || {}, m = d.message || {};
  if (!k.id || !k.remoteJid) return null;
  const ext = m.extendedTextMessage || {}, img = m.imageMessage, doc = m.documentMessage, vid = m.videoMessage;
  const ctx = ext.contextInfo || (img && img.contextInfo) || (vid && vid.contextInfo) || (doc && doc.contextInfo) || {};
  let tipo = 'texto', texto = m.conversation || ext.text || '', mime = null;
  if (img) { tipo = 'imagem'; texto = img.caption || ''; mime = img.mimetype || 'image/jpeg'; }
  else if (doc && /^image\//.test(doc.mimetype || '')) { tipo = 'imagem'; texto = doc.caption || ''; mime = doc.mimetype; }
  else if (vid || (doc && /^video\//.test(doc.mimetype || ''))) { const v = vid || doc; tipo = 'video'; texto = v.caption || ''; mime = v.mimetype || 'video/mp4'; }
  else if (m.audioMessage) tipo = 'audio';
  else if (!texto) return null; // figurinha, reação, enquete...
  const grupo = /@g\.us$/.test(k.remoteJid);
  const autor = [k.participant, k.participantAlt, k.participantPn, d.participant, k.remoteJidAlt, k.senderPn, grupo ? null : k.remoteJid].filter(Boolean);
  return {
    id: k.id,
    chat: k.remoteJid,
    grupo,
    deMim: !!k.fromMe,
    autor: autor.length ? autor : [k.remoteJid],
    nome: d.pushName || '',
    tipo, texto: texto.trim(), mime,
    mencoes: ctx.mentionedJid || [],
    citada: ctx.stanzaId ? { id: ctx.stanzaId, autor: ctx.participant || '', texto: textoCitado(ctx.quotedMessage) } : null,
    quando: Number(d.messageTimestamp) ? Number(d.messageTimestamp) * 1000 : Date.now(),
  };
}

function textoCitado(q) {
  if (!q) return '';
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || '';
}

const ehDe = (jids, ids) => jids.some(j => ids.includes(j));

// Conversa social que nem vale chamar a IA.
function soConversa(texto) {
  const t = String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  if (t.includes('?')) return false;
  return /^(ok|okay|blz|beleza|show|top|valeu|vlw|obrigad[oa]|obg|brigad[oa]|tmj|massa|perfeito|otimo|boa|bom dia|boa tarde|boa noite|oi|ola|kk+|haha+|rs+|sim|nao|isso|entendi|certo|fechou|deu certo|funcionou|amem)( [a-z]+){0,2}$/.test(t);
}

// Horário: "24h" ou "8-22" (hora de São Paulo).
function dentroDoHorario(horario, agora = new Date()) {
  if (!horario || !/-/.test(horario)) return true;
  const [ini, fim] = horario.split('-').map(Number);
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }).format(agora));
  return ini <= fim ? h >= ini && h < fim : h >= ini || h < fim;
}

// Teto de respostas por hora.
function criarLimite(porHora) {
  const marcas = [];
  return {
    pode(agora = Date.now()) { while (marcas.length && agora - marcas[0] > 3600e3) marcas.shift(); return marcas.length < porHora; },
    usar(agora = Date.now()) { marcas.push(agora); },
  };
}

// Um bloco do arquivo de aprendizado. Tira < > e crase (não deixa fechar a tag do material) e corta a pergunta.
function blocoAprendido({ perfil, pergunta, resposta, quando }) {
  const limpa = (t, max) => String(t || '').replace(/[<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return `\n## [${perfil}] ${quando}\nPergunta: ${limpa(pergunta, 300)}\nResposta do dono: ${limpa(resposta, 1500)}\n`;
}

module.exports = { blocoAprendido, lista, lerGrupos, extrair, ehDe, soConversa, dentroDoHorario, criarLimite };
