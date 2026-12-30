const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { lerJson, material } = require('../src/ia');

test('lerJson: motivo válido passa, inválido vira vazio', () => {
  assert.equal(lerJson('{"acao":"escalar","resposta":"","recado":"x","motivo":"nao_sei"}').motivo, 'nao_sei');
  assert.equal(lerJson('{"acao":"escalar","resposta":"","recado":"x","motivo":"talvez"}').motivo, '');
});

function pasta() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'conh-'));
  for (const [f, t] of [['comum/regras.md', 'REGRAS'], ['alunos/curso.md', 'CURSO'], ['compradores/guia-instalacao.md', 'GUIA']]) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t);
  }
  const aprendido = path.join(d, 'aprendido.md');
  fs.writeFileSync(aprendido, '\n## [alunos] 10/12\nPergunta: tem certificado?\nResposta do dono: TEM_SIM\n\n## [compradores] 10/12\nPergunta: zip?\nResposta do dono: ZIP_NOVO\n');
  return { pasta: d, aprendido };
}

test('material dos alunos: comum + alunos, sem o guia dos compradores', () => {
  const m = material('alunos', pasta());
  assert.match(m, /REGRAS/); assert.match(m, /CURSO/); assert.doesNotMatch(m, /GUIA/);
});

test('aprendido só entra no perfil certo', () => {
  const o = pasta();
  assert.match(material('alunos', o), /TEM_SIM/); assert.doesNotMatch(material('alunos', o), /ZIP_NOVO/);
  assert.match(material('compradores', o), /ZIP_NOVO/);
});

test('sem arquivo de aprendido não quebra', () => {
  const o = pasta(); fs.unlinkSync(o.aprendido);
  assert.match(material('alunos', o), /CURSO/);
});

test('material lê o ARQUIVO_APRENDIDO na hora (o servidor define ao subir)', () => {
  const o = pasta();
  process.env.ARQUIVO_APRENDIDO = o.aprendido;
  try { assert.match(material('alunos', { pasta: o.pasta }), /TEM_SIM/); }
  finally { delete process.env.ARQUIVO_APRENDIDO; }
});

test('pedido do modelo forte: sem ferramenta obrigatória (Sonnet 5.5 recusa), strict e espaço pro raciocínio', () => {
  const { corpo } = require('../src/ia');
  const args = { historico: '', msg: { nome: 'Ana', tipo: 'texto', texto: 'oi?' }, perfil: 'alunos', privado: false };
  const f = corpo(args, { forte: true }), r = corpo(args, { forte: false });
  assert.equal(f.tool_choice.type, 'auto'); assert.equal(f.tools[0].strict, true);
  assert.equal(f.tools[0].input_schema.additionalProperties, false);
  assert.ok(f.max_tokens >= 4000); assert.equal(f.output_config.effort, 'medium');
  assert.equal(r.tool_choice.type, 'tool'); assert.equal(r.model, 'claude-haiku-5-5');
});
