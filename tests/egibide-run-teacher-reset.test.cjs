const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createHarness(options = {}) {
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) || null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key)
  };
  const roomObject = { visible: true };
  const hiddenObject = { visible: false };
  const root = {
    children: [roomObject, hiddenObject],
    add(object) { this.children.push(object); object.parent = this; },
    remove(object) { this.children.splice(this.children.indexOf(object), 1); object.parent = null; }
  };
  class Vector {
    set() { return this; }
    applyQuaternion() { return this; }
    copy() { return this; }
    add() { return this; }
  }
  class Mesh {
    constructor() { this.position = new Vector(); this.quaternion = new Vector(); }
  }
  const THREE = {
    Vector3: Vector, Quaternion: class {}, Mesh,
    CanvasTexture: class { dispose() {} },
    PlaneGeometry: class { dispose() {} },
    MeshBasicMaterial: class { dispose() {} }
  };
  const left = { mapping: 'xr-standard', buttons: [{ pressed: false }, { pressed: false }] };
  const right = { mapping: 'xr-standard', buttons: [{ pressed: false }, { pressed: false }] };
  let nextFrame;
  const handlers = {};
  const session = {
    inputSources: [{ handedness: 'left', gamepad: left }, { handedness: 'right', gamepad: right }],
    requestAnimationFrame(fn) { nextFrame = fn; },
    addEventListener(name, fn) { handlers[name] = fn; },
    removeEventListener() {}
  };
  const scene = {
    renderer: { xr: { getSession: () => options.noSession ? null : session } },
    object3D: root,
    camera: { getWorldPosition() {}, getWorldQuaternion() {} },
    is: () => false,
    style: { setProperty() {}, removeProperty() {} },
    querySelectorAll: () => [],
    enterVR() { if (options.reject) return Promise.reject(new Error('denied')); return Promise.resolve(); }
  };
  const ctx2d = { fillRect() {}, strokeRect() {}, fillText() {} };
  const children = new Map();
  function fakeElement() {
    return {
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      value: '', dataset: {}, textContent: '', innerHTML: '',
      addEventListener(name, callback) { this[name] = callback; },
      querySelector(selector) {
        if (!children.has(selector)) children.set(selector, fakeElement());
        return children.get(selector);
      },
      querySelectorAll: () => [],
      focus() {}
    };
  }
  const backdrop = fakeElement();
  const documentHandlers = {};
  const windowHandlers = {};
  const timers = new Map();
  let nextTimer = 0;
  const document = {
    currentScript: { src: 'https://example.test/egibide-run.js' },
    readyState: 'loading',
    body: { classList: { add() {}, remove() {} }, appendChild() {} },
    head: { appendChild() {} },
    createElement: (tag) => tag === 'canvas' ? { getContext: () => ctx2d } : tag === 'div' ? backdrop : fakeElement(),
    getElementById: () => null,
    querySelector: (selector) => selector === 'a-scene' && !options.noScene ? scene : null,
    querySelectorAll: () => [],
    addEventListener(name, callback) { documentHandlers[name] = callback; }
  };
  const location = { href: 'https://example.test/sala.html', pathname: '/sala.html' };
  const window = { addEventListener(name, callback) { windowHandlers[name] = callback; } };
  const savedRanks = [];
  const firebase = {
    apps: [{}],
    auth() {},
    database: () => ({ ref: () => ({ push: async (rank) => { savedRanks.push(rank); return { key: 'id' }; } }) })
  };
  window.firebase = firebase;
  window.__egibideAuthPromise = Promise.resolve({});
  const context = {
    window, document, location, THREE, URL, URLSearchParams, firebase, localStorage: storage,
    sessionStorage: storage, console,
    setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval: () => 1, clearInterval() {}, Date, Promise
  };
  const source = fs.readFileSync(path.join(__dirname, '..', 'egibide-run.js'), 'utf8')
    .replace('renderRankingInto(rankListEl, null);', 'void 0;')
    .replace('renderRankingInto(rankListEl, savedId);', 'void 0;')
    .replace('  /* ---------- Auto-arranque ---------- */',
      '  window.__test = { activateTeacherControllers, loadFinishedRun, saveFinishedRun, loadRun, showTimeUpModal, markCurrentRoomFinished, computePoints };\n  /* ---------- Auto-arranque ---------- */');
  vm.runInNewContext(source, context);
  return {
    api: window.__test, left, right, handlers, location, roomObject, hiddenObject, storage,
    status: { textContent: '' }, button: { disabled: false }, backdrop, children, savedRanks, window,
    documentHandlers, windowHandlers, document,
    fireResetTimer() {
      const entry = [...timers.entries()].find(([, timer]) => timer.delay === 5000);
      if (!entry) return false;
      timers.delete(entry[0]); entry[1].fn(); return true;
    },
    frame(time) { assert(nextFrame, 'se esperaba un fotograma XR'); const fn = nextFrame; nextFrame = null; fn(time); }
  };
}

test('al completar o saltar la sala retira la presencia antes de mostrar la valoración', () => {
  for (const skipped of [false, true]) {
    const h = createHarness();
    let left = 0;
    h.window.EgibideMP = { leaveRoom() { left++; } };
    h.api.markCurrentRoomFinished({ skipped });
    assert.equal(left, 1);
    assert.equal(h.window.__egibideRoomFinished, true);
    assert.equal(h.window.__egModalOpen, true);
  }
});

test('otorga 200 puntos por sala y descuenta 50 por cada salto', () => {
  const h = createHarness();
  assert.equal(h.api.computePoints({ completed: [{}, {}], skipped: [{}] }), 350);
});

test('sin escena VR abre el Nexo conservando el resultado pendiente', () => {
  const h = createHarness({ noScene: true });
  h.api.saveFinishedRun({ run: { completed: [{}] }, rankSaved: false });
  h.api.activateTeacherControllers(h.status, h.button);
  assert.match(h.location.href, /nexo\.html$/);
  assert.equal(h.api.loadFinishedRun().run.completed.length, 1);
  assert.equal(h.button.disabled, true);
});

test('sin escena VR ni resultado guardado no abandona la pantalla', () => {
  const h = createHarness({ noScene: true });
  h.api.activateTeacherControllers(h.status, h.button);
  assert.match(h.location.href, /sala\.html$/);
  assert.match(h.status.textContent, /No se ha podido recuperar/);
});

function press(pad, value) {
  pad.buttons.forEach((button) => { button.pressed = value; });
}

test('requiere ambos mandos liberados y después la combinación continua durante tres segundos', () => {
  const h = createHarness();
  h.api.saveFinishedRun({ run: { active: true }, rankSaved: false });
  press(h.left, true); press(h.right, true);
  h.api.activateTeacherControllers(h.status, h.button);
  assert.equal(h.roomObject.visible, false);
  let blocked = false;
  h.handlers.selectstart({ stopImmediatePropagation() { blocked = true; } });
  assert(blocked);
  h.frame(0); h.frame(4000);
  assert.match(h.location.href, /sala\.html$/);
  press(h.left, false); press(h.right, false);
  h.frame(4100);
  press(h.left, true); press(h.right, true);
  h.frame(4200); h.frame(7199);
  assert.match(h.location.href, /sala\.html$/);
  h.frame(7200);
  assert.match(h.location.href, /jugar\.html$/);
  assert.equal(h.api.loadFinishedRun(), null);
  assert.equal(h.roomObject.visible, true);
  assert.equal(h.hiddenObject.visible, false);
});

test('una interrupción o desconexión de un mando reinicia el contador', () => {
  const h = createHarness();
  h.api.saveFinishedRun({ run: { active: true } });
  h.api.activateTeacherControllers(h.status, h.button);
  h.frame(0);
  press(h.left, true); press(h.right, true);
  h.frame(100); h.frame(2000);
  press(h.right, false);
  h.frame(2100);
  press(h.right, true);
  h.frame(2200); h.frame(5100);
  assert.match(h.location.href, /sala\.html$/);
  h.right.mapping = '';
  h.frame(5200);
  h.right.mapping = 'xr-standard';
  h.frame(9000);
  assert.match(h.location.href, /sala\.html$/);
  press(h.left, false); press(h.right, false);
  h.frame(9100);
  press(h.left, true); press(h.right, true);
  h.frame(9200); h.frame(12200);
  assert.match(h.location.href, /jugar\.html$/);
});

test('cerrar VR conserva el resultado y permite volver a intentarlo', () => {
  const h = createHarness();
  h.api.saveFinishedRun({ run: { active: true }, rankSaved: true });
  h.api.activateTeacherControllers(h.status, h.button);
  h.handlers.end();
  assert.equal(h.button.disabled, false);
  assert.equal(h.roomObject.visible, true);
  assert.equal(h.api.loadFinishedRun().rankSaved, true);
  assert.match(h.status.textContent, /desconectaron/);
});

test('conserva una partida caducada para mostrar el resultado tras recargar', () => {
  const h = createHarness();
  h.storage.setItem('egibide_random_run_v2', JSON.stringify({ active: true, endAt: 1 }));
  assert.equal(h.api.loadRun().endAt, 1);
});

test('el resultado final conserva la puntuación y elimina los botones de repetir y menú', () => {
  const h = createHarness({ noSession: true });
  const run = { active: true, endAt: 1, durationSec: 300, startedAt: 1, completed: [], skipped: [] };
  h.storage.setItem('egibide_random_run_v2', JSON.stringify(run));
  h.api.showTimeUpModal(false);
  assert.equal(h.api.loadFinishedRun().run.endAt, 1);
  assert.equal(h.storage.getItem('egibide_random_run_v2'), null);
  assert.match(h.backdrop.innerHTML, /eg-activate-controllers/);
  assert.doesNotMatch(h.backdrop.innerHTML, /eg-play-again|eg-go-menu/);
  assert.equal(typeof h.children.get('#eg-activate-controllers').click, 'function');
});

test('guardar el ranking conserva el bloqueo y marca el resultado como guardado', async () => {
  const h = createHarness({ noSession: true });
  const run = { active: true, endAt: 1, durationSec: 300, startedAt: 1, completed: [], skipped: [] };
  h.storage.setItem('egibide_random_run_v2', JSON.stringify(run));
  h.api.showTimeUpModal(false);
  h.children.get('#eg-player-name').value = 'Ana';
  await h.children.get('#eg-save-rank').click();
  assert.equal(h.savedRanks.length, 1);
  assert.equal(h.savedRanks[0].nombre, 'A*a');
  assert.equal(h.api.loadFinishedRun().rankSaved, true);
  assert.match(h.location.href, /sala\.html$/);
});

test('el reinicio táctil requiere tres dedos durante cinco segundos sin interrupción', () => {
  const h = createHarness();
  h.api.showTimeUpModal(false);
  h.documentHandlers.touchstart({ touches: [1, 2] });
  assert.equal(h.fireResetTimer(), false);
  h.documentHandlers.touchstart({ touches: [1, 2, 3] });
  h.documentHandlers.touchend({ touches: [] });
  assert.equal(h.fireResetTimer(), false);
  h.documentHandlers.touchstart({ touches: [1, 2, 3] });
  h.documentHandlers.touchstart({ touches: [1, 2, 3, 4] });
  assert.equal(h.fireResetTimer(), false);
  h.documentHandlers.touchstart({ touches: [1, 2, 3] });
  h.documentHandlers.touchstart({ touches: [1, 2] });
  assert.equal(h.fireResetTimer(), false);
  h.documentHandlers.touchstart({ touches: [1, 2, 3] });
  assert.equal(h.fireResetTimer(), true);
  assert.match(h.location.href, /jugar\.html$/);
  assert.equal(h.api.loadFinishedRun(), null);
});

test('el reinicio táctil también admite punteros del navegador y tres dedos simultáneos', () => {
  const h = createHarness();
  h.api.showTimeUpModal(false);
  for (const pointerId of [1, 2, 3]) {
    h.documentHandlers.pointerdown({ pointerType: 'touch', pointerId });
  }
  assert.equal(h.fireResetTimer(), true);
  assert.match(h.location.href, /jugar\.html$/);
  assert.equal(h.api.loadFinishedRun(), null);
});

test('soltar un dedo antes de los cinco segundos cancela el reinicio por punteros', () => {
  const h = createHarness();
  h.api.showTimeUpModal(false);
  for (const pointerId of [1, 2, 3]) {
    h.documentHandlers.pointerdown({ pointerType: 'touch', pointerId });
  }
  h.documentHandlers.pointerup({ pointerType: 'touch', pointerId: 2 });
  assert.equal(h.fireResetTimer(), false);
  assert.match(h.location.href, /sala\.html$/);
});

test('no reinicia por toque mientras se guarda el ranking', async () => {
  const h = createHarness();
  h.api.showTimeUpModal(false);
  h.children.get('#eg-player-name').value = 'Ana';
  const saving = h.children.get('#eg-save-rank').click();
  h.documentHandlers.touchstart({ touches: [1, 2, 3] });
  h.fireResetTimer();
  assert.match(h.location.href, /sala\.html$/);
  assert.match(h.children.get('#eg-controller-status').textContent, /guardado/);
  await saving;
  assert.equal(h.savedRanks.length, 1);
});

test('comunica un fallo al activar VR sin perder el resultado', async () => {
  const h = createHarness({ reject: true, noSession: true });
  h.api.saveFinishedRun({ run: { active: true } });
  h.api.activateTeacherControllers(h.status, h.button);
  await Promise.resolve();
  assert.equal(h.button.disabled, false);
  assert.match(h.status.textContent, /No se pudo activar VR/);
  assert(h.api.loadFinishedRun());
});
