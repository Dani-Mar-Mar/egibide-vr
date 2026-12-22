const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../jugar.html'), 'utf8');
const source = html.match(/<script id="cuenta-atras-estreno">([\s\S]*?)<\/script>/)[1];
const target = Date.parse('2026-12-22T07:30:00Z');

function createCountdown(now) {
  const elements = {
    'estreno-titulo': { textContent: '' },
    'estreno-cuenta': { textContent: '' }
  };
  let interval;
  let stopped = false;
  const context = {
    Date: class extends Date { static now() { return now; } },
    document: { getElementById: id => elements[id] },
    setInterval(fn, ms) { assert.equal(ms, 1000); interval = fn; return 1; },
    clearInterval(id) { assert.equal(id, 1); stopped = true; }
  };
  vm.runInNewContext(source, context);
  return {
    elements,
    tick(time) { now = time; interval(); },
    get stopped() { return stopped; },
    get scheduled() { return !!interval; }
  };
}

test('muestra la cuenta atrás hasta las 8:30 de España y se actualiza al terminar', () => {
  const countdown = createCountdown(target - 90061000);
  assert.equal(countdown.elements['estreno-cuenta'].textContent, '1 día · 1 h · 1 min · 1 s');
  countdown.tick(target - 1);
  assert.equal(countdown.elements['estreno-cuenta'].textContent, '0 días · 0 h · 0 min · 1 s');
  countdown.tick(target);
  assert.equal(countdown.elements['estreno-titulo'].textContent, '¡Ya ha comenzado el estreno!');
  assert.equal(countdown.elements['estreno-cuenta'].textContent, '');
  assert.equal(countdown.stopped, true);
});

test('al abrir después del estreno no inicia ningún temporizador', () => {
  const countdown = createCountdown(target + 1000);
  assert.equal(countdown.elements['estreno-titulo'].textContent, '¡Ya ha comenzado el estreno!');
  assert.equal(countdown.scheduled, false);
});
