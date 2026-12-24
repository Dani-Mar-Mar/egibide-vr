const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness() {
  const source = fs.readFileSync(path.join(__dirname, '../automocion/skyrim-vr.html'), 'utf8');
  const start = source.indexOf('      function watcher(ahora) {');
  const end = source.indexOf('      function avisoAnfitrion(', start);
  assert.ok(start !== -1 && end !== -1);
  const bram = { id: 'bram', x: 0, z: 0, ocupado: 0 };
  const toren = { id: 'toren', x: 1, z: 0, ocupado: 0 };
  const orin = { id: 'orin', x: 30, z: 0, ocupado: 0 };
  const sven = { id: 'sven', x: 31, z: 0, ocupado: 0 };
  const N = { porId: { bram, toren, orin, sven }, lista: [], andando: (n) => !!n.andando };
  const IA = { _tAmbGlobal: 200000, _tCharla: 0, ocupado: {}, cola: [], incs: {},
    estimulo(est) { this.cola.push(est); } };
  const context = { N, IA, K: { noche: 0 }, C: {}, Math,
    CHARLAS: [['orin', 'sven', 'Hola'], ['bram', 'toren', 'Buenos días']],
    azar: (list) => list[0], jugadoresCerca: () => [{ x: 0, z: 0 }], vigiaAtaques() {} };
  vm.runInNewContext(source.slice(start, end) + '\nthis.watcher = watcher;', context);
  return { ...context, bram, toren };
}

test('reintenta la charla cuando antes no había una pareja disponible', () => {
  const h = harness();
  h.toren.andando = true;
  h.watcher(200000);
  assert.equal(h.IA.cola.length, 0);
  assert.equal(h.IA._tCharla, 0);
  h.toren.andando = false;
  h.watcher(202000);
  assert.equal(h.IA.cola.length, 1);
  assert.equal(h.IA.cola[0].para, 'bram');
  assert.equal(h.IA.cola[0].de, 'toren');
  assert.equal(h.IA.cola[0].max, 2);
  h.watcher(204000);
  assert.equal(h.IA.cola.length, 1);
});

test('no inicia una charla si un participante ya tiene un turno pendiente', () => {
  const h = harness();
  h.IA.cola.push({ para: 'toren' });
  h.watcher(200000);
  assert.equal(h.IA.cola.length, 1);
  assert.equal(h.IA._tCharla, 0);
});
