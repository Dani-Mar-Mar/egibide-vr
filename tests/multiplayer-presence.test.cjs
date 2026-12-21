const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness() {
  let time = 100000;
  let position = { x: 1, y: 1.6, z: 2 };
  let interval;
  let frame;
  const writes = [];
  let disconnect = () => Promise.resolve();
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { return this.set(v.x, v.y, v.z); }
    distanceTo() { return 0; }
    lerp() { return this; }
  }
  const camera = {
    updateMatrixWorld() {},
    getWorldPosition(v) { v.set(position.x, position.y, position.z); },
    getWorldQuaternion() {}
  };
  const ref = {
    onDisconnect() { return { remove() { writes.push(['register']); return disconnect(); } }; },
    set(value) { writes.push(['set', value]); return Promise.resolve(); },
    update(value) { writes.push(['update', value]); return Promise.resolve(); },
    remove() { writes.push(['remove']); return Promise.resolve(); }
  };
  const database = Object.assign(() => ({}), { ServerValue: { TIMESTAMP: { '.sv': 'timestamp' } } });
  const context = {
    console, window: {},
    firebase: { database },
    document: {
      getElementById() { return null; },
      querySelector() { return null; }
    },
    THREE: { Vector3, Quaternion: class {}, Euler: class { setFromQuaternion() { this.x = 0.1; this.y = 0.2; } } },
    Date: class extends Date { static now() { return time; } },
    performance: { now() { return time; } },
    setInterval(fn) { interval = fn; return 1; },
    clearInterval() {},
    requestAnimationFrame(fn) { frame = fn; }
  };
  let source = fs.readFileSync(path.join(__dirname, '../egibide-mp.js'), 'utf8');
  source = source.replace('  window.EgibideMP = {',
    '  window.__test = { state, publishPresence, leavePresence, isRecentPlayer, updatePeerPose, startPoseAndHoldLoop, startRenderLoop };\n  window.EgibideMP = {');
  vm.runInNewContext(source, context);
  const api = context.window.__test;
  api.state.myPlayerRef = ref;
  api.state.sceneEl = { camera };
  api.state.connected = true;
  api.state.badgeEl = { style: {}, textContent: '' };
  return {
    ...api, writes, context,
    setTime(value) { time = value; },
    setPosition(value) { position = value; },
    setDisconnect(fn) { disconnect = fn; },
    tick() { interval(); },
    frame() { frame(time); }
  };
}

test('publica la posición actual después de registrar onDisconnect', async () => {
  const h = harness();
  let resolveRegistration;
  h.setDisconnect(() => new Promise(resolve => { resolveRegistration = resolve; }));
  const pending = h.publishPresence();
  assert.deepEqual(h.writes.map(write => write[0]), ['register']);
  h.setPosition({ x: 8, y: 1.7, z: -4 });
  resolveRegistration();
  await pending;
  assert.deepEqual(h.writes.map(write => write[0]), ['register', 'set']);
  assert.equal(h.writes[1][1].x, 8);
  assert.equal(h.writes[1][1].z, -4);
  assert.equal(h.writes[1][1].yaw, 0.2);
  assert.equal(h.state.presenceReady, true);
});

test('no inicia el multijugador si la sala terminó antes de cargarlo', async () => {
  const h = harness();
  h.context.window.__egibideRoomFinished = true;
  await h.context.window.EgibideMP.init();
  assert.equal(h.state.started, false);
  assert.equal(h.writes.length, 0);
});

test('el ciclo real de página y conexión elimina y vuelve a publicar la presencia', async () => {
  const h = harness();
  const listeners = new Map();
  const refs = new Map();
  const removed = [];
  const writes = [];
  const cleanupResults = [];
  const scene = {
    hasLoaded: true, children: [], camera: h.state.sceneEl.camera,
    appendChild() {}, addEventListener() {}
  };
  class Ref {
    constructor(name) { this.name = name; this.events = {}; }
    child(name) { return getRef(`${this.name}/${name}`); }
    once() {
      if (this.name === '.info/serverTimeOffset') return Promise.resolve({ val: () => 0 });
      return Promise.resolve({ forEach(callback) {
        callback({
          key: 'stale',
          val: () => ({ lastSeen: 70000 }),
          ref: { transaction(update) {
            cleanupResults.push(update({ lastSeen: 70000 }), update({ lastSeen: 99999 }));
            return Promise.resolve();
          } }
        });
      } });
    }
    on(event, callback) { this.events[event] = callback; }
    limitToLast() { return this; }
    onDisconnect() { return { remove: () => Promise.resolve() }; }
    set(data) { writes.push(data); return Promise.resolve(); }
    remove() { removed.push(this.name); return Promise.resolve(); }
  }
  function getRef(name) {
    if (!refs.has(name)) refs.set(name, new Ref(name));
    return refs.get(name);
  }
  const database = Object.assign(() => ({ ref: getRef }), { ServerValue: { TIMESTAMP: { '.sv': 'timestamp' } } });
  h.context.firebase = { database, auth() {}, apps: [{}] };
  h.context.window.firebase = h.context.firebase;
  h.context.window.__egibideAuthPromise = Promise.resolve({});
  h.context.window.addEventListener = (name, fn) => listeners.set(name, fn);
  h.context.document.querySelector = selector => selector === 'a-scene' ? scene : null;
  h.context.document.createElement = () => ({ setAttribute() {}, object3D: {} });
  h.context.location = { pathname: '/automocion/sala5.html', search: '' };
  h.context.URLSearchParams = URLSearchParams;
  h.context.MutationObserver = class { observe() {} };
  h.state.connected = false;
  await h.context.window.EgibideMP.init();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(cleanupResults, [null, undefined]);
  const connected = getRef('.info/connected').events.value;
  connected({ val: () => true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, 1);
  listeners.get('pagehide')({ persisted: true });
  assert.equal(removed.includes(h.state.myPlayerRef.name), true);
  h.setPosition({ x: 7, y: 1.6, z: 8 });
  listeners.get('pageshow')({ persisted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.at(-1).x, 7);
  connected({ val: () => false });
  h.setPosition({ x: 10, y: 1.6, z: 8 });
  connected({ val: () => true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.at(-1).x, 10);
  h.context.window.EgibideMP.leaveRoom();
  const countAfterFinishing = writes.length;
  listeners.get('pagehide')({ persisted: true });
  listeners.get('pageshow')({ persisted: true });
  connected({ val: () => false });
  connected({ val: () => true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, countAfterFinishing);
  assert.equal(removed.filter(name => name === h.state.myPlayerRef.name).length, 2);
});

test('salir durante la conexión impide publicar un avatar y volver permite registrarlo de nuevo', async () => {
  const h = harness();
  let resolveRegistration;
  h.setDisconnect(() => new Promise(resolve => { resolveRegistration = resolve; }));
  const pending = h.publishPresence();
  h.leavePresence();
  h.leavePresence();
  resolveRegistration();
  await pending;
  assert.deepEqual(h.writes.map(write => write[0]), ['register', 'remove']);
  assert.equal(h.state.presenceReady, false);
  h.state.pageHidden = false;
  h.setPosition({ x: 9, y: 1.6, z: 3 });
  h.setDisconnect(() => Promise.resolve());
  await h.publishPresence();
  assert.equal(h.writes.at(-1)[1].x, 9);
});

test('desconexión y reconexión repiten la publicación de la posición, aunque no se haya movido', async () => {
  const h = harness();
  await h.publishPresence();
  h.state.lastPoseSent = '1,1.6,2,0.2,0.1';
  h.state.connected = false;
  h.state.presenceReady = false;
  h.state.presenceGeneration++;
  h.state.connected = true;
  h.setPosition({ x: 4, y: 1.6, z: 5 });
  await h.publishPresence();
  assert.equal(h.writes.filter(write => write[0] === 'set').length, 2);
  assert.equal(h.writes.at(-1)[1].x, 4);
  assert.equal(h.state.lastPoseSent, '');
});

test('una conexión antigua no vuelve a publicar después de una reconexión', async () => {
  const h = harness();
  let resolveOld;
  h.setDisconnect(() => new Promise(resolve => { resolveOld = resolve; }));
  const old = h.publishPresence();
  h.state.connected = false;
  h.state.presenceGeneration++;
  h.state.connected = true;
  h.setDisconnect(() => Promise.resolve());
  h.setPosition({ x: 6, y: 1.6, z: 2 });
  await h.publishPresence();
  resolveOld();
  await old;
  assert.equal(h.writes.filter(write => write[0] === 'set').length, 1);
  assert.equal(h.writes.at(-1)[1].x, 6);
});

test('oculta presencias caducadas usando la hora del servidor y recupera jugadores activos', () => {
  const h = harness();
  h.state.serverTimeOffset = 60000;
  assert.equal(h.isRecentPlayer({ lastSeen: 159000 }), true);
  assert.equal(h.isRecentPlayer({ lastSeen: 134999 }), false);
  assert.equal(h.isRecentPlayer({}), false);
  let removed = 0;
  h.state.peers.set('old', {
    lastSeen: 134999,
    el: { parentNode: { removeChild() { removed++; } } }
  });
  h.startRenderLoop();
  h.frame();
  assert.equal(removed, 1);
  assert.equal(h.state.peers.size, 0);
});

test('mantiene el latido sin compañeros y no envía posiciones después de salir', async () => {
  const h = harness();
  await h.publishPresence();
  h.startPoseAndHoldLoop();
  h.tick();
  assert.equal(h.writes.at(-1)[0], 'update');
  assert.ok(h.writes.at(-1)[1].lastSeen);
  h.leavePresence();
  const count = h.writes.length;
  h.setTime(120000);
  h.tick();
  assert.equal(h.writes.length, count);
});
