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
  const location = { href: 'https://example.test/sala.html', pathname: '/sala.html', reload() { this.reloaded = true; } };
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
      '  window.__test = { loadFinishedRun, saveFinishedRun, loadRun, showTimeUpModal, markCurrentRoomFinished, computePoints };\n  /* ---------- Auto-arranque ---------- */');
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

test('conserva una partida caducada para mostrar el resultado tras recargar', () => {
  const h = createHarness();
  h.storage.setItem('egibide_random_run_v2', JSON.stringify({ active: true, endAt: 1 }));
  assert.equal(h.api.loadRun().endAt, 1);
});

test('el resultado final permite elegir salas sin esperar al docente', () => {
  const h = createHarness({ noSession: true });
  const run = { active: true, endAt: 1, durationSec: 300, startedAt: 1, completed: [], skipped: [] };
  h.storage.setItem('egibide_random_run_v2', JSON.stringify(run));
  h.api.showTimeUpModal(false);
  assert.equal(h.api.loadFinishedRun().run.endAt, 1);
  assert.equal(h.storage.getItem('egibide_random_run_v2'), null);
  assert.match(h.backdrop.innerHTML, /eg-play-again/);
  assert.doesNotMatch(h.backdrop.innerHTML, /avisa al docente|Activar mandos/);
  h.children.get('#eg-play-again').click();
  assert.match(h.location.href, /jugar\.html$/);
  assert.equal(h.api.loadFinishedRun(), null);
});

test('guardar el ranking conserva el resultado y permite elegir salas', async () => {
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

test('una partida antigua caducada puede recuperarse sin borrar su progreso', () => {
  const h = createHarness();
  const run = { active: true, endAt: 1, startedAt: 1, completed: [{ path: 'a.html' }], skipped: [] };
  h.api.showTimeUpModal(false, { run, rankSaved: true });
  h.children.get('#eg-continue-run').click();
  assert.equal(h.location.reloaded, true);
  assert.equal(h.api.loadFinishedRun(), null);
  assert.equal(h.api.loadRun().completed[0].path, 'a.html');
});
