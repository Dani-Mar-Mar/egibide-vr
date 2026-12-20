const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('el tutorial conserva sus ejercicios y reduce las esperas automáticas', () => {
  const html = fs.readFileSync(path.join(__dirname, '../electromecanica/Sala 8.html'), 'utf8');
  const source = html.slice(html.indexOf('function tutNext()'), html.indexOf('function startJob('));
  const timers = [];
  let started = false;
  const context = {
    G: { mode: 'tutorial', tut: 0, liftT: 0 },
    zTut: {},
    say() {},
    drawMonitor() {},
    later(delay, callback) { timers.push({ delay, callback }); },
    startJob() { started = true; }
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  context.tutNext();
  const first = timers.shift();
  first.callback();
  const second = timers.shift();
  second.callback();
  assert.equal(context.G.waitFor, 'ball');
  assert.equal(context.zTut.active, true);

  context.tutNext();
  assert.equal(context.G.waitFor, 'lift');
  context.tutNext();
  const last = timers.shift();
  last.callback();
  assert.equal(started, true);
  assert.ok(first.delay + second.delay + last.delay <= 12);
});
