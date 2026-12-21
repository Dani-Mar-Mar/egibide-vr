/**
 * egibide-mp.js — Multijugador Drop-In Universal con Autenticación Anónima y Sincronización de Objetos
 */
(function () {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDwleXaZ4CG35fQYvBhZD1T6Mtpun2ak7c',
    authDomain: 'escape-room-vr-34ee1.firebaseapp.com',
    databaseURL: 'https://escape-room-vr-34ee1-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'escape-room-vr-34ee1',
    storageBucket: 'escape-room-vr-34ee1.firebasestorage.app',
    messagingSenderId: '520782590575',
    appId: '1:520782590575:web:e89a61991b78d88d95939a'
  };

  const COLORS = ['#5af5c8', '#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a78bfa'];
  const PEER_TIMEOUT_MS = 25000;
  const SYNC_TAGS = new Set([
    'a-entity', 'a-box', 'a-sphere', 'a-cylinder', 'a-plane', 'a-cone',
    'a-torus', 'a-ring', 'a-octahedron', 'a-dodecahedron', 'a-circle',
    'a-text', 'a-image', 'a-gltf-model', 'a-obj-model', 'a-collada-model'
  ]);

  const state = {
    started: false,
    db: null,
    roomRef: null,
    playersRef: null,
    myPlayerRef: null,
    eventsRef: null,
    stateRef: null,
    heldRef: null,
    modulesRef: null,
    myId: 'p_' + Math.random().toString(36).slice(2, 9),
    myName: 'Explorador ' + Math.floor(10 + Math.random() * 89),
    myColor: COLORS[Math.floor(Math.random() * COLORS.length)],
    initTime: 0,
    sceneEl: null,
    avatarsRoot: null,
    badgeEl: null,
    uidMap: new Map(),
    peers: new Map(),
    remoteHeld: new Map(),
    localHeldUid: null,
    lastInteractUntil: 0,
    lastInteractedEl: null,
    remoteBeams: [],
    actionHandlers: [],
    poseTimer: null,
    rafStarted: false,
    lastPoseSent: '',
    lastClickSig: '',
    lastClickTime: 0,
    serverTimeOffset: 0,
    connected: false,
    pageHidden: false,
    roomLeft: false,
    presenceReady: false,
    presenceGeneration: 0,
    lastPresenceAttempt: 0
  };

  function serverNow() {
    return Date.now() + state.serverTimeOffset;
  }

  function isRecentPlayer(data) {
    return !!data && typeof data.lastSeen === 'number' &&
      Number.isFinite(data.lastSeen) && serverNow() - data.lastSeen <= PEER_TIMEOUT_MS;
  }

  function currentPose() {
    const camObj = getActiveCameraObject();
    if (!camObj) return null;
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    camObj.updateMatrixWorld(true);
    camObj.getWorldPosition(wp);
    camObj.getWorldQuaternion(wq);
    euler.setFromQuaternion(wq, 'YXZ');
    return {
      x: +wp.x.toFixed(2), y: +wp.y.toFixed(2), z: +wp.z.toFixed(2),
      yaw: +euler.y.toFixed(2), pitch: +euler.x.toFixed(2),
      lastSeen: firebase.database.ServerValue.TIMESTAMP
    };
  }

  async function publishPresence() {
    if (!state.connected || state.pageHidden || !state.myPlayerRef) return;
    const generation = ++state.presenceGeneration;
    state.lastPresenceAttempt = Date.now();
    state.presenceReady = false;
    try {
      await state.myPlayerRef.onDisconnect().remove();
      if (generation !== state.presenceGeneration || !state.connected || state.pageHidden) return;
      const pose = currentPose();
      if (!pose) {
        console.warn('[EgibideMP] No se puede publicar la presencia sin una cámara activa.');
        return;
      }
      await state.myPlayerRef.set({ name: state.myName, color: state.myColor, ...pose });
      if (generation !== state.presenceGeneration || !state.connected || state.pageHidden) return;
      state.lastPoseSent = '';
      state.presenceReady = true;
    } catch (err) {
      console.warn('[EgibideMP] No se pudo publicar la presencia:', err);
      updateRoomBadge('⚠️ No se pudo conectar al multijugador');
    }
  }

  function leavePresence() {
    if (state.pageHidden) return;
    state.pageHidden = true;
    state.presenceReady = false;
    state.presenceGeneration++;
    if (state.localHeldUid && state.heldRef) {
      state.heldRef.child(state.localHeldUid).remove().catch((err) => {
        console.warn('[EgibideMP] No se pudo liberar el objeto al salir:', err);
      });
      state.localHeldUid = null;
    }
    if (state.myPlayerRef) {
      state.myPlayerRef.remove().catch((err) => {
        console.warn('[EgibideMP] No se pudo retirar la presencia al salir:', err);
      });
    }
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        resolve();
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('No se pudo cargar ' + src));
      document.head.appendChild(s);
    });
  }

  function ensureAnonAuth() {
    if (window.__egibideAuthPromise) return window.__egibideAuthPromise;
    window.__egibideAuthPromise = new Promise((resolve, reject) => {
      const auth = firebase.auth();
      const unsub = auth.onAuthStateChanged((user) => {
        unsub();
        if (user) {
          resolve(user);
        } else {
          auth.signInAnonymously()
            .then((cred) => resolve(cred.user))
            .catch((err) => {
              window.__egibideAuthPromise = null;
              reject(err);
            });
        }
      }, (err) => {
        window.__egibideAuthPromise = null;
        reject(err);
      });
    });
    return window.__egibideAuthPromise;
  }

  async function ensureFirebase() {
    if (!window.firebase || typeof window.firebase.database !== 'function' || typeof window.firebase.auth !== 'function') {
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
      await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-database-compat.js');
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(FIREBASE_CONFIG);
    }
    await ensureAnonAuth();
  }

  function updateRoomBadge(errorText) {
    if (!state.badgeEl) {
      const div = document.createElement('div');
      div.id = 'egibide-mp-badge';
      div.style.cssText = [
        'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)',
        'z-index:9999', 'padding:6px 14px', 'border-radius:999px',
        'font:700 12px/1.2 system-ui,sans-serif', 'pointer-events:none',
        'background:rgba(8,16,28,0.88)', 'color:#5af5c8',
        'border:1px solid #5af5c8', 'box-shadow:0 4px 14px rgba(0,0,0,0.35)',
        'display:none'
      ].join(';');
      document.body.appendChild(div);
      state.badgeEl = div;
    }

    if (errorText) {
      state.badgeEl.style.display = 'block';
      state.badgeEl.style.color = '#fca5a5';
      state.badgeEl.style.borderColor = '#ef4444';
      state.badgeEl.textContent = errorText;
      return;
    }

    const total = state.peers.size + 1;
    if (total <= 1) {
      state.badgeEl.style.display = 'none';
    } else {
      state.badgeEl.style.display = 'block';
      state.badgeEl.style.color = '#5af5c8';
      state.badgeEl.style.borderColor = '#5af5c8';
      state.badgeEl.textContent = `👥 ${total} jugadores en esta sala`;
    }
  }

  function getActiveCameraObject() {
    const s = state.sceneEl;
    if (!s) return null;
    if (s.renderer && s.renderer.xr && s.renderer.xr.isPresenting) {
      return s.renderer.xr.getCamera();
    }
    if (s.camera) return s.camera;
    const camEl = document.querySelector('[camera], a-camera');
    return camEl ? camEl.getObject3D('camera') : null;
  }

  function getLocalPlayerRoots() {
    const roots = [];
    const camEl = document.querySelector('a-camera, [camera]');
    const rigEl = document.getElementById('rig') || document.getElementById('player') || (camEl && camEl.parentElement !== state.sceneEl ? camEl.parentElement : null);
    if (camEl) roots.push(camEl);
    if (rigEl && rigEl !== state.sceneEl) roots.push(rigEl);
    return roots;
  }

  function isInsideLocalPlayer(el) {
    if (!el) return false;
    const roots = getLocalPlayerRoots();
    return roots.some((r) => r === el || r.contains(el));
  }

  function indexSceneEntities(sceneEl) {
    state.uidMap.clear();
    let counter = 0;
    const playerRoots = getLocalPlayerRoots();

    function walk(node) {
      if (!node || !node.children) return;
      for (const child of Array.from(node.children)) {
        if (child.id === 'mp-avatars-root') continue;
        const tag = child.tagName ? child.tagName.toLowerCase() : '';
        const isPlayerNode =
          tag === 'a-camera' ||
          tag === 'a-cursor' ||
          child.hasAttribute('camera') ||
          playerRoots.includes(child);

        if (!isPlayerNode && SYNC_TAGS.has(tag)) {
          const uid = child.id ? `id_${child.id}` : `mp_${counter++}`;
          child.dataset.mpUid = uid;
          child._mpOrigParent = child.parentElement;
          state.uidMap.set(uid, child);
        }
        if (!isPlayerNode) {
          walk(child);
        }
      }
    }
    walk(sceneEl);
  }

  function findSyncTarget(el) {
    let cur = el;
    while (cur && cur !== state.sceneEl) {
      if (cur.dataset && cur.dataset.mpUid) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function makeNameTagMesh(name, color) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8, 16, 28, 0.88)';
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
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.21), mat);
    mesh.position.set(0, 0.52, 0);
    return mesh;
  }

  function createPeerAvatar(id, data) {
    if (state.peers.has(id) || !state.avatarsRoot) return;
    if (!isRecentPlayer(data)) return;

    const color = data.color || '#5af5c8';
    const name = data.name || 'Explorador';
    const sx = typeof data.x === 'number' ? data.x : 0;
    const sy = typeof data.y === 'number' ? data.y : 1.6;
    const sz = typeof data.z === 'number' ? data.z : 0;

    const root = document.createElement('a-entity');
    root.setAttribute('position', `${sx} ${sy} ${sz}`);

    root.innerHTML = `
      <a-cylinder position="0 -0.76 0" radius="0.22" height="0.92" segments-radial="12"
        material="color: ${color}; roughness: 0.6; side: double"></a-cylinder>
      <a-entity class="mp-head" position="0 0 0">
        <a-sphere radius="0.20" segments-width="12" segments-height="10"
          material="color: #f1f5f9; side: double"></a-sphere>
        <a-box position="0 0.02 -0.16" width="0.27" height="0.10" depth="0.09"
          material="color: #0f172a; emissive: ${color}; emissiveIntensity: 0.7"></a-box>
        <a-entity class="mp-hand" position="0.34 -0.38 -0.48">
          <a-octahedron radius="0.065"
            material="color: ${color}; emissive: ${color}; emissiveIntensity: 0.95"></a-octahedron>
        </a-entity>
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
      lastSeen: data.lastSeen,
      targetPos: new THREE.Vector3(sx, sy, sz),
      targetYaw: data.yaw || 0,
      targetPitch: data.pitch || 0
    });

    updateRoomBadge();
  }

  function updatePeerPose(id, data) {
    if (!data) return;
    if (!isRecentPlayer(data)) {
      removePeerAvatar(id);
      return;
    }
    let peer = state.peers.get(id);
    if (!peer) {
      createPeerAvatar(id, data);
      peer = state.peers.get(id);
      if (!peer) return;
    }
    peer.lastSeen = data.lastSeen;
    if (typeof data.x === 'number') peer.targetPos.set(data.x, data.y, data.z);
    if (typeof data.yaw === 'number') peer.targetYaw = data.yaw;
    if (typeof data.pitch === 'number') peer.targetPitch = data.pitch;
  }

  function removePeerAvatar(id) {
    const peer = state.peers.get(id);
    if (!peer) return;
    if (peer.el && peer.el.parentNode) peer.el.parentNode.removeChild(peer.el);
    state.peers.delete(id);
    state.remoteHeld.forEach((info, uid) => {
      if (info.peerId === id) state.remoteHeld.delete(uid);
    });
    updateRoomBadge();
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

    const ringGeo = new THREE.RingGeometry(0.14, 0.28, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: peer.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(to);
    ring.lookAt(from);
    state.avatarsRoot.object3D.add(ring);

    state.remoteBeams.push({ line, geo, mat, ring, ringGeo, ringMat, life: 0.45, maxLife: 0.45 });
  }

  function captureEntityState(el) {
    if (!el || !el.object3D) return null;
    const p = el.object3D.position;
    const r = el.object3D.rotation;
    const s = el.object3D.scale;
    const snap = {
      p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)],
      r: [+THREE.MathUtils.radToDeg(r.x).toFixed(1), +THREE.MathUtils.radToDeg(r.y).toFixed(1), +THREE.MathUtils.radToDeg(r.z).toFixed(1)],
      s: [+s.x.toFixed(3), +s.y.toFixed(3), +s.z.toFixed(3)],
      v: el.object3D.visible !== false
    };
    const col = el.getAttribute('color');
    if (col) snap.c = String(col);
    const mat = el.getAttribute('material');
    if (mat && typeof mat === 'object' && mat.color) snap.mc = String(mat.color);
    const val = el.getAttribute('value');
    if (val !== null && val !== undefined) snap.val = String(val);
    const txt = el.getAttribute('text');
    if (txt && typeof txt === 'object' && txt.value !== undefined) snap.tval = String(txt.value);
    return snap;
  }

  function applyEntityState(uid, snap) {
    const el = state.uidMap.get(uid);
    if (!el || !snap || !el.object3D) return;
    if (state.localHeldUid === uid) return;

    el._mpRemoteLock = Date.now() + 450;

    if (isInsideLocalPlayer(el) && el._mpOrigParent) {
      el._mpOrigParent.appendChild(el);
    }

    if (Array.isArray(snap.p)) {
      el.object3D.position.set(snap.p[0], snap.p[1], snap.p[2]);
      el.setAttribute('position', `${snap.p[0]} ${snap.p[1]} ${snap.p[2]}`);
    }
    if (Array.isArray(snap.r)) {
      el.setAttribute('rotation', `${snap.r[0]} ${snap.r[1]} ${snap.r[2]}`);
    }
    if (Array.isArray(snap.s)) {
      el.object3D.scale.set(snap.s[0], snap.s[1], snap.s[2]);
    }
    if (typeof snap.v === 'boolean') {
      el.object3D.visible = snap.v;
      el.setAttribute('visible', snap.v ? 'true' : 'false');
    }
    if (snap.c) el.setAttribute('color', snap.c);
    if (snap.mc) el.setAttribute('material', 'color', snap.mc);
    if (snap.val !== undefined) el.setAttribute('value', snap.val);
    if (snap.tval !== undefined) el.setAttribute('text', 'value', snap.tval);
  }

  function broadcastEntityState(el) {
    if (!state.stateRef || !el || !el.dataset || !el.dataset.mpUid) return;
    if (el._mpRemoteLock && Date.now() < el._mpRemoteLock) return;
    const uid = el.dataset.mpUid;
    const snap = captureEntityState(el);
    if (!snap) return;
    const sig = JSON.stringify(snap);
    if (el._mpLastSnapSig === sig) return;
    el._mpLastSnapSig = sig;
    state.stateRef.child(uid).set({
      actor: state.myId,
      snap,
      ts: Date.now()
    }).catch(() => {});
  }

  function startRenderLoop() {
    if (state.rafStarted) return;
    state.rafStarted = true;
    const camWorldPos = new THREE.Vector3();
    const handWorldPos = new THREE.Vector3();
    let last = performance.now();

    function step(now) {
      requestAnimationFrame(step);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const alpha = 1 - Math.exp(-12 * dt);

      const camObj = getActiveCameraObject();
      if (camObj) {
        camObj.updateMatrixWorld(true);
        camObj.getWorldPosition(camWorldPos);
      }

      state.peers.forEach((peer, id) => {
        if (!isRecentPlayer(peer)) {
          removePeerAvatar(id);
          return;
        }
        peer.el.object3D.position.lerp(peer.targetPos, alpha);
        peer.headEl.object3D.rotation.y += (peer.targetYaw - peer.headEl.object3D.rotation.y) * alpha;
        peer.headEl.object3D.rotation.x += (peer.targetPitch - peer.headEl.object3D.rotation.x) * alpha;
        peer.tagMesh.lookAt(camWorldPos);
      });

      state.remoteHeld.forEach((info, uid) => {
        const peer = state.peers.get(info.peerId);
        const el = state.uidMap.get(uid);
        if (!peer || !el || !el.object3D) return;
        peer.handEl.object3D.updateMatrixWorld(true);
        peer.handEl.object3D.getWorldPosition(handWorldPos);
        el.object3D.visible = true;
        el.object3D.position.lerp(handWorldPos, 0.45);
        el.object3D.rotation.y = peer.targetYaw;
      });

      for (let i = state.remoteBeams.length - 1; i >= 0; i--) {
        const b = state.remoteBeams[i];
        b.life -= dt;
        if (b.life <= 0) {
          state.avatarsRoot.object3D.remove(b.line);
          state.avatarsRoot.object3D.remove(b.ring);
          b.geo.dispose();
          b.mat.dispose();
          b.ringGeo.dispose();
          b.ringMat.dispose();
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

  function startPoseAndHoldLoop() {
    if (state.poseTimer) clearInterval(state.poseTimer);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const objWp = new THREE.Vector3();
    let lastHeartbeat = 0;
    let lastCheckedObjPos = new THREE.Vector3();

    state.poseTimer = setInterval(() => {
      if (!state.myPlayerRef || state.pageHidden) return;
      if (!state.presenceReady) {
        if (state.connected && Date.now() - state.lastPresenceAttempt >= 5000) publishPresence();
        return;
      }
      const now = Date.now();
      const camObj = getActiveCameraObject();
      if (!camObj) return;

      camObj.updateMatrixWorld(true);
      camObj.getWorldPosition(wp);
      camObj.getWorldQuaternion(wq);
      euler.setFromQuaternion(wq, 'YXZ');

      let foundHeldEl = null;
      state.uidMap.forEach((el) => {
        if (isInsideLocalPlayer(el)) foundHeldEl = el;
      });

      if (!foundHeldEl && state.lastInteractedEl && state.lastInteractedEl.object3D) {
        const cand = state.lastInteractedEl;
        if (!cand._mpRemoteLock || now > cand._mpRemoteLock) {
          cand.object3D.getWorldPosition(objWp);
          const distToCam = objWp.distanceTo(wp);
          const moved = objWp.distanceTo(lastCheckedObjPos);
          lastCheckedObjPos.copy(objWp);
          if (distToCam < 2.3 && moved > 0.04) {
            foundHeldEl = cand;
          }
        }
      }

      const newHeldUid = foundHeldEl ? foundHeldEl.dataset.mpUid : null;
      if (newHeldUid !== state.localHeldUid) {
        if (state.localHeldUid) {
          const prevEl = state.uidMap.get(state.localHeldUid);
          if (prevEl) broadcastEntityState(prevEl);
          if (state.heldRef) {
            state.heldRef.child(state.localHeldUid).remove().catch(() => {});
          }
        }
        state.localHeldUid = newHeldUid;
        if (newHeldUid && state.heldRef && state.peers.size > 0) {
          state.heldRef.child(newHeldUid).set({
            holder: state.myId,
            ts: now
          }).catch(() => {});
        }
      }

      if (state.peers.size === 0) {
        if (now - lastHeartbeat > 5000) {
          lastHeartbeat = now;
          state.myPlayerRef.update({ lastSeen: firebase.database.ServerValue.TIMESTAMP }).catch((err) => {
            console.warn('[EgibideMP] No se pudo actualizar la presencia:', err);
          });
        }
        return;
      }

      const pose = {
        x: +wp.x.toFixed(2),
        y: +wp.y.toFixed(2),
        z: +wp.z.toFixed(2),
        yaw: +euler.y.toFixed(2),
        pitch: +euler.x.toFixed(2),
        lastSeen: firebase.database.ServerValue.TIMESTAMP
      };

      const sig = `${pose.x},${pose.y},${pose.z},${pose.yaw},${pose.pitch}`;
      if (sig === state.lastPoseSent && now - lastHeartbeat < 4500) return;
      state.lastPoseSent = sig;
      lastHeartbeat = now;

      state.myPlayerRef.update(pose).catch((err) => {
        console.warn('[EgibideMP] No se pudo actualizar la posición:', err);
      });
    }, 100);
  }

  function attachAutoModuleSync(sceneEl) {
    const tmpPos = new THREE.Vector3();

    function getRaycasterTarget() {
      const rayEls = document.querySelectorAll('[raycaster]');
      for (const rEl of rayEls) {
        const comp = rEl.components && rEl.components.raycaster;
        if (comp && comp.intersectedEls && comp.intersectedEls.length > 0) {
          const syncEl = findSyncTarget(comp.intersectedEls[0]);
          if (syncEl) return syncEl;
        }
      }
      return null;
    }

    function recordLocalInteraction(rawTarget, eventType) {
      let target = findSyncTarget(rawTarget);
      if (!target) target = getRaycasterTarget();
      if (!target) return;
      if (target._mpReplaying) return;

      const uid = target.dataset.mpUid;
      if (!uid) return;

      const now = Date.now();
      state.lastInteractUntil = now + 2600;
      state.lastInteractedEl = target;

      setTimeout(() => broadcastEntityState(target), 60);
      setTimeout(() => broadcastEntityState(target), 450);

      if (uid === state.lastClickSig && now - state.lastClickTime < 180) return;
      state.lastClickSig = uid;
      state.lastClickTime = now;

      target.object3D.getWorldPosition(tmpPos);
      if (state.eventsRef && state.peers.size > 0) {
        state.eventsRef.push({
          actor: state.myId,
          uid,
          ev: eventType,
          pos: { x: +tmpPos.x.toFixed(2), y: +tmpPos.y.toFixed(2), z: +tmpPos.z.toFixed(2) },
          ts: now
        }).catch(() => {});
      }
    }

    sceneEl.addEventListener('mousedown', (e) => {
      if (e.detail && e.detail._fromRemote) return;
      recordLocalInteraction(e.target, 'mousedown');
    }, true);

    sceneEl.addEventListener('click', (e) => {
      if (e.detail && e.detail._fromRemote) return;
      recordLocalInteraction(e.target, 'click');
    }, true);

    window.addEventListener('keydown', () => {
      state.lastInteractUntil = Date.now() + 2200;
    });

    const observer = new MutationObserver((mutations) => {
      if (Date.now() > state.lastInteractUntil) return;
      const changed = new Set();
      for (const m of mutations) {
        const el = findSyncTarget(m.target);
        if (el && (!el._mpRemoteLock || Date.now() > el._mpRemoteLock)) {
          changed.add(el);
        }
      }
      changed.forEach((el) => broadcastEntityState(el));
    });

    observer.observe(sceneEl, {
      subtree: true,
      attributes: true,
      attributeFilter: ['position', 'rotation', 'scale', 'visible', 'color', 'material', 'value', 'text', 'src']
    });
  }

  window.EgibideMP = {
    async init(options = {}) {
      if (state.started || window.__egibideRoomFinished) return;

      const sceneEl = document.querySelector('a-scene');
      if (!sceneEl) return;
      state.started = true;
      state.sceneEl = sceneEl;

      try {
        await ensureFirebase();
      } catch (err) {
        console.warn('[EgibideMP] Error cargando/autenticando Firebase:', err);
        updateRoomBadge('⚠️ Activa Auth Anónima en Firebase');
        return;
      }

      const startInScene = () => {
        state.initTime = Date.now();
        if (options.playerName) state.myName = options.playerName;

        indexSceneEntities(sceneEl);

        state.avatarsRoot = document.createElement('a-entity');
        state.avatarsRoot.setAttribute('id', 'mp-avatars-root');
        sceneEl.appendChild(state.avatarsRoot);

        state.db = firebase.database();

        const decodedPath = decodeURIComponent(location.pathname || '');
        const parts = decodedPath.split('/').filter(Boolean);
        const roomRaw = parts.slice(-2).join('_').replace(/\.html$/i, '') || 'sala';
        const roomSlug = (options.roomId || roomRaw).replace(/[.#$\[\]\/]/g, '_');
        const groupParam = (new URLSearchParams(location.search).get('grupo') || 'publica').replace(/[.#$\[\]\/]/g, '_');

        state.roomRef = state.db.ref(`salas/${groupParam}/${roomSlug}`);
        state.playersRef = state.roomRef.child('jugadores');
        state.eventsRef = state.roomRef.child('eventos');
        state.stateRef = state.roomRef.child('estado');
        state.heldRef = state.roomRef.child('mano');
        state.modulesRef = state.roomRef.child('modulos');
        state.myPlayerRef = state.playersRef.child(state.myId);

        const serverOffsetRef = state.db.ref('.info/serverTimeOffset');
        const updateServerOffset = (snap) => {
          const offset = snap.val();
          if (typeof offset === 'number' && Number.isFinite(offset)) state.serverTimeOffset = offset;
        };
        serverOffsetRef.on('value', updateServerOffset);

        Promise.all([state.playersRef.once('value'), serverOffsetRef.once('value')]).then(([snap, offsetSnap]) => {
          updateServerOffset(offsetSnap);
          let activeOthers = 0;
          snap.forEach((child) => {
            const v = child.val() || {};
            if (typeof v.lastSeen === 'number' && !isRecentPlayer(v)) {
              const lastSeen = v.lastSeen;
              child.ref.transaction((current) => {
                if (current && current.lastSeen === lastSeen && !isRecentPlayer(current)) return null;
                return;
              }).catch((err) => {
                console.warn('[EgibideMP] No se pudo limpiar una presencia antigua:', err);
              });
            } else if (child.key !== state.myId) {
              if (isRecentPlayer(v)) activeOthers++;
            }
          });

          if (activeOthers === 0) {
            state.eventsRef.remove().catch(() => {});
            state.stateRef.remove().catch(() => {});
            state.heldRef.remove().catch(() => {});
            state.modulesRef.remove().catch(() => {});
          }

          const connectedRef = state.db.ref('.info/connected');
          connectedRef.on('value', (connSnap) => {
            state.connected = connSnap.val() === true;
            if (!state.connected) {
              state.presenceReady = false;
              state.presenceGeneration++;
              return;
            }
            if (state.localHeldUid) {
              state.heldRef.child(state.localHeldUid).onDisconnect().remove().catch((err) => {
                console.warn('[EgibideMP] No se pudo registrar la liberación del objeto:', err);
              });
            }
            publishPresence();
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

          state.eventsRef.limitToLast(30).on('child_added', (child) => {
            const val = child.val();
            if (!val || val.actor === state.myId) return;
            const peer = state.peers.get(val.actor);
            const isRecent = !val.ts || (Date.now() - val.ts < 8000);
            if (peer && val.pos && isRecent) {
              spawnRemoteBeam(peer, val.pos);
            }
            if (val.uid && isRecent) {
              const targetEl = state.uidMap.get(val.uid);
              if (targetEl) {
                targetEl._mpReplaying = true;
                setTimeout(() => { targetEl._mpReplaying = false; }, 180);
                ['mousedown', 'mouseup', 'click'].forEach((evName) => {
                  if (typeof targetEl.emit === 'function') {
                    targetEl.emit(evName, { _fromRemote: true }, true);
                  }
                  targetEl.dispatchEvent(new CustomEvent(evName, { bubbles: true, detail: { _fromRemote: true } }));
                });
              }
            }
          });

          const handleStateSnap = (child) => {
            const val = child.val();
            if (!val || val.actor === state.myId || !val.snap) return;
            applyEntityState(child.key, val.snap);
          };
          state.stateRef.on('child_added', handleStateSnap);
          state.stateRef.on('child_changed', handleStateSnap);

          const handleHeldSnap = (child) => {
            const val = child.val();
            if (!val || val.holder === state.myId) return;
            state.remoteHeld.set(child.key, { peerId: val.holder });
          };
          state.heldRef.on('child_added', handleHeldSnap);
          state.heldRef.on('child_changed', handleHeldSnap);
          state.heldRef.on('child_removed', (child) => {
            state.remoteHeld.delete(child.key);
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

          attachAutoModuleSync(sceneEl);
          startRenderLoop();
          startPoseAndHoldLoop();
        }).catch((err) => {
          console.warn('[EgibideMP] No se pudo consultar la sala:', err);
          updateRoomBadge('⚠️ No se pudo conectar al multijugador');
        });

        window.addEventListener('pagehide', leavePresence);
        window.addEventListener('pageshow', (event) => {
          if (!event.persisted || !state.pageHidden || state.roomLeft) return;
          state.pageHidden = false;
          publishPresence();
        });
      };

      if (sceneEl.hasLoaded) {
        startInScene();
      } else {
        sceneEl.addEventListener('loaded', startInScene, { once: true });
      }
    },

    leaveRoom() {
      state.roomLeft = true;
      leavePresence();
    },

    emitAction(moduleId, data = {}, targetPos = null) {
      if (!state.modulesRef) return;
      const safeId = String(moduleId).replace(/[.#$\[\]\/]/g, '_');
      state.modulesRef.child(safeId).set({
        actor: state.myId,
        data,
        targetPos: targetPos
          ? { x: +targetPos.x.toFixed(2), y: +targetPos.y.toFixed(2), z: +targetPos.z.toFixed(2) }
          : null,
        ts: Date.now()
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
