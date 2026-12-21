const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function readRoom(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
}

function extract(text, start, end) {
  const first = text.indexOf(start);
  assert.notEqual(first, -1, `No se encontró ${start}`);
  const last = text.indexOf(end, first);
  assert.notEqual(last, -1, `No se encontró ${end}`);
  return text.slice(first, last);
}

function component(text, name, context) {
  const source = extract(text, `AFRAME.registerComponent('${name}', {`, '\n    });') + '\n    });';
  let result;
  context.AFRAME = { registerComponent(_name, definition) { result = definition; } };
  vm.runInNewContext(source, context);
  return result;
}

test('Automoción 5 abre la puerta tras colocar todas las piezas, incluidas las de la cajonera', () => {
  const html = readRoom('automocion/sala5.html');
  const defs = extract(html, 'const MACHINED_PARTS_DEF = [', '\n    const SNOW_GLOBES_DEF');
  const snap = extract(html, 'function snapPartToPedestal(partId)', '\n    function completePhase1()');
  const state = { snappedParts: {}, door12Open: false };
  const bodies = [];
  let opened = 0;
  const context = {
    GameState: state,
    PhysicsWorld: { bodies },
    document: { getElementById() { return null; } },
    SoundFX: { snap() {} },
    emitMPEvent() {},
    showToast() {},
    renderMainMonitor() {},
    completePhase1() { opened++; state.door12Open = true; }
  };
  vm.createContext(context);
  const parts = vm.runInContext(`${defs}\nMACHINED_PARTS_DEF`, context);
  assert.equal(parts.length, 6);
  assert.equal(parts.filter(p => p.inCabinet).length, 2);
  context.MACHINED_PARTS_DEF = parts;
  for (const part of parts) {
    bodies.push({ id: part.id, vel: { set() {} }, pos: { set() {} }, el: { setAttribute() {} } });
  }
  vm.runInContext(snap, context);
  parts.slice(0, -1).forEach(part => context.snapPartToPedestal(part.id));
  assert.equal(opened, 0);
  context.snapPartToPedestal(parts.at(-1).id);
  context.snapPartToPedestal(parts.at(-1).id);
  assert.equal(opened, 1);
});

test('Electromecánica 6 desbloquea con tres herramientas y mantiene la selección de batería correcta', () => {
  const html = readRoom('electromecanica/Sala6.html');
  const items = [];
  const zones = [];
  const node = {
    setAttribute() {},
    object3D: { getWorldPosition() {} }
  };
  const context = {
    document: {
      getElementById(id) { return id === 'world-items' ? { appendChild(item) { items.push(item); } } : node; },
      querySelector() { return node; }
    },
    THREE: { Vector3: class {}, MathUtils: { degToRad: n => n * Math.PI / 180 } },
    SnapSystem: { register(zone) { zones.push(zone); } },
    MonitorDisplay: { update() {} },
    createToolEntity(id) { return { id }; },
    createBatteryEntity(id, _label, voltage, good) { return { id, voltage, dataset: { good: good ? '1' : '0' } }; },
    refreshAllRaycasters() {},
    setTimeout() {},
    BATTERY_BENCH_ACTIVE: false
  };
  const manager = component(html, 'game-manager', context);
  let door = 0;
  manager.el = { sceneEl: { object3D: { updateMatrixWorld() {} } } };
  manager.clearWorldItems = () => { items.length = 0; zones.length = 0; };
  manager.extendDuendeWithKey = () => {};
  manager.registerDoorSnap = (_key, room) => { door = room; };
  manager.startRoom(1);
  assert.equal(zones.length, 3);
  zones[0].onSnap();
  zones[1].onSnap();
  assert.equal(door, 0);
  zones[2].onSnap();
  assert.equal(door, 2);

  manager.startRoom(2);
  const batteries = items.filter(item => item.id.startsWith('bat-'));
  assert.equal(batteries.length, 5);
  assert.equal(batteries.filter(item => item.dataset.good === '1').length, 1);
  const batteryZone = zones.find(zone => zone.id === 'car-battery-zone');
  assert.equal(batteryZone.canAccept(batteries.find(item => item.dataset.good === '0')), false);
  assert.equal(batteryZone.canAccept(batteries.find(item => item.dataset.good === '1')), true);
  batteryZone.onSnap();
  assert.equal(door, 3);
});

test('Soldadura GB conserva todos los requisitos antes de desbloquear la soldadura', () => {
  const html = readRoom('soldadura/Sala GB.html');
  const zones = [], pieces = [], gifts = [];
  const dummy = () => ({
    setAttribute() {},
    appendChild() {},
    classList: { add() {} }
  });
  const game = { sleighSnapped: 0, giftsOpened: 0, welderSnapped: 0, weldSeams: [] };
  const context = {
    GAME: game,
    document: { createElement: dummy, getElementById: dummy },
    createSnapZone(zone) { zones.push(zone); },
    createGrabbableItem(item) { pieces.push(item); },
    createGiftBox(gift) { gifts.push(gift); }
  };
  vm.createContext(context);
  vm.runInContext(extract(html, 'function buildGameplayEntities()', '\n    // =========================================================================\n    // 13.'), context);
  context.buildGameplayEntities();
  assert.equal(pieces.filter(item => zones.some(zone => zone.id === item.snapId && zone.category === 'sleigh')).length, 4);
  assert.equal(pieces.filter(item => zones.some(zone => zone.id === item.snapId && zone.category === 'welder')).length, 4);
  assert.equal(gifts.length, 1);
  assert.equal(zones.filter(zone => zone.category === 'sleigh').length, 4);
  assert.ok([...pieces, ...gifts].every(item => Math.abs(item.x) <= 3 && item.z >= 23 && item.z <= 31));
  let revealed = 0;
  game.weldSeams = [{ welded: false, el: { setAttribute() { revealed++; } } }];
  vm.runInContext(extract(html, 'function checkSeamUnlock()', '\n    function updateItemPhysics('), context);
  game.sleighSnapped = 3; game.giftsOpened = 1; game.welderSnapped = 4;
  context.checkSeamUnlock();
  assert.equal(revealed, 0);
  game.sleighSnapped = 4; game.giftsOpened = 0;
  context.checkSeamUnlock();
  assert.equal(revealed, 0);
  game.giftsOpened = 1; game.welderSnapped = 3;
  context.checkSeamUnlock();
  assert.equal(revealed, 0);
  game.welderSnapped = 4;
  context.checkSeamUnlock();
  assert.equal(revealed, 1);
  let gunChecks = 0;
  context.getHeldWeldingGun = () => { gunChecks++; return null; };
  vm.runInContext(extract(html, 'function updateWelding(dt)', '\n    // =========================================================================\n    // 14.'), context);
  game.giftsOpened = 0;
  context.updateWelding(1);
  assert.equal(gunChecks, 0);
  game.giftsOpened = 1;
  context.updateWelding(1);
  assert.equal(gunChecks, 1);
});

test('Soldadura AA acepta un acertijo y mantiene el orden de los tres tramos', () => {
  const html = readRoom('soldadura/salaAA.html');
  const context = {
    SoundFX: { playStepDone() {}, playError() {}, playSnap() {}, stopWeld() {}, playVictory() {} },
    document: { querySelector() { return null; } },
    window: {}
  };
  const manager = component(html, 'workshop-manager', context);
  const riddleArray = extract(html, 'this.riddles = [', '\n\n        this.activeRiddleIndex');
  const riddles = vm.runInNewContext(`(function(){ ${riddleArray} return this.riddles; }).call({})`);
  manager.riddles = riddles;
  manager.refreshRiddlePanel = () => {};
  manager.refreshSnapVisibility = () => {};
  manager.updateMonitor = () => {};
  manager.flashSparks = () => {};
  manager.tmpA = { distanceTo() { return 0; } };
  manager.snaps = Object.fromEntries([1, 2, 3].map(i => [`pipe${i}`, { pos: {}, rot: {}, radius: 1 }]));
  const item = n => ({
    components: { 'grabbable-item': { data: { category: `pipe-${n}` }, lockAt() {} } },
    object3D: { getWorldPosition() {} }
  });
  for (let i = 0; i < riddles.length; i++) {
    manager.state = { riddle1Solved: false, pipe1Placed: false, pipe2Placed: false, pipe3Placed: false };
    manager.activeRiddleIndex = i;
    manager.onItemReleased(item(1));
    assert.equal(manager.state.pipe1Placed, false);
    manager.onRiddleAnswer(riddles[i].options.findIndex(option => !option.correct));
    assert.equal(manager.state.riddle1Solved, false);
    manager.onRiddleAnswer(riddles[i].options.findIndex(option => option.correct));
    assert.equal(manager.getActiveRiddleIndex(), -1);
    manager.onItemReleased(item(3));
    assert.equal(manager.state.pipe3Placed, false);
    manager.onItemReleased(item(1));
    manager.onItemReleased(item(2));
    manager.onItemReleased(item(3));
    assert.equal(manager.state.pipe3Placed, true);
  }
  let wins = 0;
  manager.showVictoryPanel = () => { wins++; };
  Object.assign(manager.state, {
    pipeTightened: true, pipeWelded: true, sleighPuzzleSolved: true,
    plate1Placed: true, plate2Placed: true, squarePlaced: true, boltPlaced: true,
    sleighWelded: false, won: false
  });
  manager.checkVictory();
  assert.equal(wins, 0);
  manager.state.sleighWelded = true;
  manager.checkVictory();
  manager.checkVictory();
  assert.equal(wins, 1);
});
