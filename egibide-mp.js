/**
 * egibide-mp.js — Multijugador Drop-In para salas A-Frame con Firebase Realtime Database
 * - Si estás solo en la sala: no crea avatares ni envía tráfico de posición.
 * - Si entra otra persona a la misma sala (p. ej. desde "Sala aleatoria"):
 *   aparece su avatar 3D mirando hacia donde mira y se ven sus interacciones con los módulos.
 * - Al cerrar pestaña o salir: onDisconnect() borra su avatar al instante.
 */
(function () {
  'use strict';

  const FIREBASE_CONFIG = {
    authDomain: 'escape-room-vr-34ee1.firebaseapp.com',
    databaseURL: 'https://escape-room-vr-34ee1-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'escape-room-vr-34ee1'
  };

  const COLORS = ['#5af5c8', '#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a78bfa'];

  const state = {
    db: null,
    roomRef: null,
    playersRef: null,
    myPlayerRef: null,
    modulesRef: null,
    myId: 'p_' + Math.random().toString(36).slice(2, 9),
    myName: 'Explorador ' + Math.floor(10 + Math.random() * 89),
    myColor: COLORS[Math.floor(Math.random() * COLORS.length)],
    initTime: 0,
    rigEl: null,
    camEl: null,
    avatarsRoot: null,
    peers: new Map(),
    remoteBeams: [],
    actionHandlers: [],
    poseTimer: null,
    rafStarted: false,
    lastPoseSent: ''
  };

  function makeNameTagMesh(name, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8, 16, 28, 0.84)';
    ctx.fillRect(4, 4, 248, 56);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 128, 34);

    const tex = new THREE.CanvasTexture(c);
    if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), mat);
    mesh.position.set(0, 2.15, 0);
    return mesh;
  }

  function createPeerAvatar(id, data) {
    if (state.peers.has(id) || !state.avatarsRoot) return;
    const color = data.color || '#5af5c8';
    const name = data.name || 'Visitante';

    const root = document.createElement('a-entity');
    const sx = typeof data.x === 'number' ? data.x : 0;
    const sy = typeof data.y === 'number' ? data.y : 0.5;
    const sz = typeof data.z === 'number' ? data.z : 16;
    root.setAttribute('position', `${sx} ${sy} ${sz}`);

    root.innerHTML = `
      <a-cylinder position="0 0.88 0" radius="0.24" height="0.95" segments-radial="10"
        material="color: ${color}; roughness: 0.7"></a-cylinder>
      <a-entity class="mp-head" position="0 1.62 0">
        <a-sphere radius="0.21" segments-width="12" segments-height="10" color="#f1f5f9"></a-sphere>
        <a-box position="0 0.02 -0.17" width="0.28" height="0.11" depth="0.1"
          material="color: #0f172a; emissive: ${color}; emissiveIntensity: 0.55"></a-box>
      </a-entity>
      <a-entity class="mp-hand" position="0.34 1.15 -0.32">
        <a-octahedron radius="0.075"
          material="color: ${color}; emissive: ${color}; emissiveIntensity: 0.9"></a-octahedron>
      </a-entity>
    `;

    state.avatarsRoot.appendChild(root);
    const tagMesh = makeNameTagMesh(name, color);
    root.object3D.add(tagMesh);

    state.peers.set(id, {
      id,
      name,
      color,
      el: root,
      headEl: root.querySelector('.mp-head'),
      handEl: root.querySelector('.mp-hand'),
      tagMesh,
      targetPos: new THREE.Vector3(sx, sy, sz),
      targetYaw: data.yaw || 0,
      targetPitch: data.pitch || 0
    });
  }

  function updatePeerPose(id, data) {
    const peer = state.peers.get(id);
    if (!peer || !data) return;
    if (typeof data.x === 'number') peer.targetPos.set(data.x, data.y, data.z);
    if (typeof data.yaw === 'number') peer.targetYaw = data.yaw;
    if (typeof data.pitch === 'number') peer.targetPitch = data.pitch;
  }

  function removePeerAvatar(id) {
    const peer = state.peers.get(id);
    if (!peer) return;
    if (peer.el && peer.el.parentNode) peer.el.parentNode.removeChild(peer.el);
    state.peers.delete(id);
  }

  function spawnRemoteBeam(peer, targetPos) {
    if (!peer || !targetPos || !state.avatarsRoot) return;
    const from = new THREE.Vector3();
    peer.handEl.object3D.getWorldPosition(from);
    const to = new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z);

    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color: peer.color, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geo, mat);
    state.avatarsRoot.object3D.add(line);

    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 20);
    const ringMat = new THREE.MeshBasicMaterial({ color: peer.color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(to);
    ring.lookAt(from);
    state.avatarsRoot.object3D.add(ring);

    state.remoteBeams.push({ line, geo, mat, ring, ringGeo, ringMat, life: 0.4, maxLife: 0.4 });
  }

  function startRenderLoop() {
    if (state.rafStarted) return;
    state.rafStarted = true;
    const camWorldPos = new THREE.Vector3();
    let last = performance.now();

    function step(now) {
      requestAnimationFrame(step);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const alpha = 1 - Math.exp(-12 * dt);

      if (state.camEl && state.camEl.object3D) {
        state.camEl.object3D.getWorldPosition(camWorldPos);
      }

      state.peers.forEach((peer) => {
        peer.el.object3D.position.lerp(peer.targetPos, alpha);
        peer.headEl.object3D.rotation.y += (peer.targetYaw - peer.headEl.object3D.rotation.y) * alpha;
        peer.headEl.object3D.rotation.x += (peer.targetPitch - peer.headEl.object3D.rotation.x) * alpha;
        peer.tagMesh.lookAt(camWorldPos);
      });

      for (let i = state.remoteBeams.length - 1; i >= 0; i--) {
        const b = state.remoteBeams[i];
        b.life -= dt;
        if (b.life <= 0) {
          state.avatarsRoot.object3D.remove(b.line);
          state.avatarsRoot.object3D.remove(b.ring);
          b.geo.dispose(); b.mat.dispose();
          b.ringGeo.dispose(); b.ringMat.dispose();
          state.remoteBeams.splice(i, 1);
          continue;
        }
        const k = b.life / b.maxLife;
        b.mat.opacity = k;
        b.ringMat.opacity = k;
        const s = 1 + (1 - k) * 1.4;
        b.ring.scale.set(s, s, s);
      }
    }
    requestAnimationFrame(step);
  }

  function startPoseLoop() {
    if (state.poseTimer) clearInterval(state.poseTimer);
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const quat = new THREE.Quaternion();

    state.poseTimer = setInterval(() => {
      if (!state.myPlayerRef || state.peers.size === 0 || !state.rigEl || !state.camEl) return;

      const p = state.rigEl.object3D.position;
      state.camEl.object3D.getWorldQuaternion(quat);
      euler.setFromQuaternion(quat, 'YXZ');

      const pose = {
        x: +p.x.toFixed(2),
        y: +p.y.toFixed(2),
        z: +p.z.toFixed(2),
        yaw: +euler.y.toFixed(2),
        pitch: +euler.x.toFixed(2)
      };

      const sig = `${pose.x},${pose.y},${pose.z},${pose.yaw},${pose.pitch}`;
      if (sig === state.lastPoseSent) return;
      state.lastPoseSent = sig;

      state.myPlayerRef.update(pose).catch(() => {});
    }, 100);
  }

  window.EgibideMP = {
    init(options = {}) {
      if (!window.firebase || !FIREBASE_CONFIG.databaseURL) return;

      const sceneEl = document.querySelector('a-scene');
      if (!sceneEl) return;

      state.initTime = Date.now();
      state.rigEl = document.getElementById(options.rigId || 'rig');
      state.camEl = document.getElementById(options.camId || 'cam');
      if (options.playerName) state.myName = options.playerName;

      state.avatarsRoot = document.createElement('a-entity');
      state.avatarsRoot.setAttribute('id', 'mp-avatars-root');
      sceneEl.appendChild(state.avatarsRoot);

      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      state.db = firebase.database();

      const rawSlug = (location.pathname.split('/').pop() || 'sala').replace(/\.html$/i, '');
      const roomSlug = (options.roomId || rawSlug).replace(/[.#$\[\]\/]/g, '_');
      const groupParam = (new URLSearchParams(location.search).get('grupo') || 'publica').replace(/[.#$\[\]\/]/g, '_');

      state.roomRef = state.db.ref(`salas/${groupParam}/${roomSlug}`);
      state.playersRef = state.roomRef.child('jugadores');
      state.modulesRef = state.roomRef.child('modulos');
      state.myPlayerRef = state.playersRef.child(state.myId);

      state.playersRef.once('value').then((snap) => {
        if (!snap.exists()) {
          state.modulesRef.remove().catch(() => {});
        }

        const p = state.rigEl ? state.rigEl.object3D.position : { x: 0, y: 0.5, z: 16 };
        const connectedRef = state.db.ref('.info/connected');
        connectedRef.on('value', (connSnap) => {
          if (connSnap.val() !== true) return;
          state.myPlayerRef.onDisconnect().remove();
          state.myPlayerRef.set({
            name: state.myName,
            color: state.myColor,
            x: +p.x.toFixed(2),
            y: +p.y.toFixed(2),
            z: +p.z.toFixed(2),
            yaw: 0,
            pitch: 0,
            joinedAt: firebase.database.ServerValue.TIMESTAMP
          });
        });

        state.playersRef.on('child_added', (child) => {
          if (child.key === state.myId) return;
          createPeerAvatar(child.key, child.val() || {});
        });
        state.playersRef.on('child_changed', (child) => {
          if (child.key === state.myId) return;
          updatePeerPose(child.key, child.val());
        });
        state.playersRef.on('child_removed', (child) => {
          if (child.key === state.myId) return;
          removePeerAvatar(child.key);
        });

        const handleModuleSnap = (child) => {
          const val = child.val();
          if (!val || val.actor === state.myId) return;
          const peer = state.peers.get(val.actor);
          if (peer && val.targetPos && Date.now() - state.initTime > 1200) {
            spawnRemoteBeam(peer, val.targetPos);
          }
          state.actionHandlers.forEach((fn) => fn(child.key, val.data || {}, peer));
        };
        state.modulesRef.on('child_added', handleModuleSnap);
        state.modulesRef.on('child_changed', handleModuleSnap);

        startRenderLoop();
        startPoseLoop();
      });

      window.addEventListener('beforeunload', () => {
        if (state.myPlayerRef) state.myPlayerRef.remove();
      });
    },

    emitAction(moduleId, data = {}, targetPos = null) {
      if (!state.modulesRef) return;
      const safeId = String(moduleId).replace(/[.#$\[\]\/]/g, '_');
      state.modulesRef.child(safeId).set({
        actor: state.myId,
        data,
        targetPos: targetPos ? { x: +targetPos.x.toFixed(2), y: +targetPos.y.toFixed(2), z: +targetPos.z.toFixed(2) } : null,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    },

    onAction(handler) {
      state.actionHandlers.push(handler);
    },

    getPeerCount() {
      return state.peers.size;
    }
  };
})();