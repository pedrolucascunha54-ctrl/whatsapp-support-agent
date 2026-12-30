// Quem é membro de qual grupo (para decidir se responde no privado). Lista guardada por 10 min.
'use strict';

function criarMembros({ grupos, buscar, agora = () => Date.now(), ttlMs = 600000 }) {
  const cache = new Map(); // jid do grupo -> { ids: Set, ate }

  async function idsDe(jid) {
    const c = cache.get(jid);
    if (c && agora() < c.ate) return c.ids;
    try {
      const ids = new Set();
      for (const p of await buscar(jid)) for (const j of [p.id, p.phoneNumber, p.jid]) if (j) ids.add(j);
      cache.set(jid, { ids, ate: agora() + ttlMs });
      return ids;
    } catch { return new Set(); } // falhou: conta como vazio e tenta de novo na próxima
  }

  async function perfilDe(autor) {
    const ordem = [...grupos].sort(([, a], [, b]) => (a === 'compradores' ? -1 : 0) - (b === 'compradores' ? -1 : 0));
    const achados = await Promise.all(ordem.map(async ([jid, perfil]) => {
      const ids = await idsDe(jid);
      return autor.some(a => ids.has(a)) ? perfil : null;
    }));
    return achados.find(Boolean) || null;
  }

  return { perfilDe };
}

module.exports = { criarMembros };
