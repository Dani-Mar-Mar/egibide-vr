const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness() {
  const html = fs.readFileSync(path.join(__dirname, '../automocion/TOTk.html'), 'utf8');
  const start = html.indexOf('        function isInterfaceTarget(target)');
  const end = html.indexOf('        let boundSession = null;', start);
  assert(start !== -1 && end !== -1);
  const handlers = {};
  const window = {
    SFX: { ensure() {} },
    addEventListener(name, fn) { handlers[name] = fn; }
  };
  let actions = 0;
  vm.runInNewContext(html.slice(start, end), {
    window, Array, Math, executePrimaryAction() { actions++; }
  });
  const target = { closest: () => null };
  const touch = (id, x = 10, y = 10) => ({ identifier: id, clientX: x, clientY: y });
  return {
    handlers, window, target, touch,
    get actions() { return actions; }
  };
}

test('un toque corto activa la acción, sin duplicarla con eventos pointer', () => {
  const h = harness();
  const t = h.touch(1);
  h.handlers.touchstart({ target: h.target, touches: [t] });
  h.handlers.pointerdown({ target: h.target, pointerType: 'touch' });
  h.handlers.touchend({ target: h.target, touches: [], changedTouches: [t] });
  h.handlers.pointerup({ target: h.target, pointerType: 'touch' });
  assert.equal(h.actions, 1);
});

test('no actúa al arrastrar, usar varios dedos o tocar una interfaz', () => {
  const h = harness();
  const t = h.touch(1);
  h.handlers.touchstart({ target: h.target, touches: [t] });
  h.handlers.touchmove({ touches: [h.touch(1, 50)] });
  h.handlers.touchend({ target: h.target, touches: [], changedTouches: [t] });
  h.handlers.touchstart({ target: h.target, touches: [t] });
  h.handlers.touchstart({ target: h.target, touches: [t, h.touch(2)] });
  h.handlers.touchend({ target: h.target, touches: [], changedTouches: [t] });
  h.handlers.touchstart({ target: { closest: () => ({}) }, touches: [t] });
  h.handlers.touchend({ target: h.target, touches: [], changedTouches: [t] });
  h.window.__egModalOpen = true;
  h.handlers.touchstart({ target: h.target, touches: [t] });
  h.handlers.touchend({ target: h.target, touches: [], changedTouches: [t] });
  assert.equal(h.actions, 0);
});
