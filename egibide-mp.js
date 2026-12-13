/**
 * egibide-mp.js — Multijugador Drop-In Universal para todas las salas A-Frame de Egibide
 * - Carga Firebase automáticamente (no requiere tocar ningún HTML).
 * - Si estás solo en la sala: no crea avatares ni envía tráfico de posición.
 * - Si entra otra persona a la misma sala: muestra su avatar 3D en su posición/mirada exacta
 *   y sincroniza automáticamente los clics en botones, teclados, palancas y objetos.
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

  const state = {
    started: false,
    db: null,
    roomRef: null,
    playersRef: null,
    myPlayerRef: null,
    eventsRef: null,
    modulesRef: null,
    myId: 'p_' + Math.random().toString(36).slice(2, 9),
    myName: 'Explorador ' + Math.floor(10 + Math.random() * 89),
    myColor: COLORS[Math.floor(Math.random() * COLORS.length)],
    initTime: 0,
    sceneEl: null,
    avatarsRoot: null,
    peers: new Map(),
    remoteBeams: [],
    actionHandlers: [],
    poseTimer: null,
    rafStarted: false,
    lastPoseSent: '',
    lastClickSig: '',
    lastClickTime: 0
  };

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

  async function ensureFirebase() {
    if (window.firebase && typeof window.firebase.database === 'function') return;
    await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
    await loadScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-database-compat.js');
  }

  /* ---------- Etiqueta flotante con el nombre ---------- */
  function makeNameTagMesh(name, color) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8, 16, 28, 0.86)';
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

  /* ---------- Avatares 3D remotos (anclados a la altura real de los ojos) ---------- */
  function createPeerAvatar(id, data) {
    if (state.peers.has(id) || !state.avatarsRoot) return;
    if (data.lastSeen && Date.now() - data.lastSeen > 22000) return;

    const color = data.color || '#5af5c8';
    const name = data.name || 'Explorador';
    const sx = typeof data.x === 'number' ? data.x : 0;
    const sy = typeof data.y === 'number' ? data.y : 1.6;
    const sz = typeof data.z === 'number' ? data.z : 0;

    const root = document.createElement('a-entity');
    root.setAttribute('position', `${sx} ${sy} ${sz}`);

    // La raíz del avatar coincide con la posición de los ojos (cámara); el torso cuelga debajo
    root.innerHTML = `
      <a-cylinder position="0 -0.76 0" radius="0.22" height="0.92" segments-radial="10"
        material="color: ${color}; roughness: 0.65"></a-cylinder>
      <a-entity class="mp-head" position="0 0 0">
        <a-sphere radius="0.20" segments-width="12" segments-height="10" color="#f1f5f9"></a-sphere>
        <a-box position="0 0.02 -0.16" width="0.27" height="0.10" depth="0.09"
          material="color: #0f172a; emissive: ${color}; emissiveIntensity: 0.65"></a-box>
      </a-entity>
      <a-entity class="mp-hand" position="0.32 -0.45 -0.30">
        <a-octahedron radius="0.07"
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
      lastSeen: data.lastSeen || Date.now(),
      targetPos: new THREE.Vector3(sx, sy, sz),
      targetYaw: data.yaw || 0,
      targetPitch: data.pitch || 0
    });
  }

  function updatePeerPose(id, data) {
    if (!data) return;
    let peer = state.peers.get(id);
    if (!peer) {
      createPeerAvatar(id, data);
      peer = state.peers.get(id);
      if (!peer) return;
    }
    peer.lastSeen = data.lastSeen || Date.now();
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

  /* ---------- Haz visual cuando otro jugador interactúa con un módulo ---------- */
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

    state.remoteBeams.push({ line, geo, mat, ring, ringGeo, ringMat, life: 0.42, maxLife: 0.42 });
  }

  /* ---------- Detección universal de cámara activa ---------- */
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

  /* ---------- Identificación determinista de cualquier módulo 3D por DOM ---------- */
  function getElementDomPath(el) {
    if (!el || !state.sceneEl) return '';
    if (el.id) return 'id:' + el.id;
    const parts = [];
    let cur = el;
    while (cur && cur !== state.sceneEl && cur.parentElement) {
      const siblings = Array.from(cur.parentElement.children).filter(
        (c) => c.id !== 'mp-avatars-root'
      );
      const idx = siblings.indexOf(cur);
      if (idx < 0) break;
      parts.unshift(idx);
      cur = cur.parentElement;
    }
    return parts.length ? 'path:' + parts.join('>') : '';
  }

  function findElementByDomPath(domPath) {
    if (!domPath || !state.sceneEl) return null;
    if (domPath.startsWith('id:')) {
      return document.getElementById(domPath.slice(3));
    }
    if (domPath.startsWith('path:')) {
      const indices = domPath.slice(5).split('>').map(Number);
      let cur = state.sceneEl;
      for (const idx of indices) {
        const children = Array.from(cur.children).filter(
          (c) => c.id !== 'mp-avatars-root'
        );
        cur = children[idx];
        if (!cur) return null;
      }
      return cur;
    }
    return null;
  }

  /* ---------- Bucle de interpolación suave a 60 fps ---------- */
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

      const camObj = getActiveCameraObject();
      if (camObj) {
        camObj.updateMatrixWorld(true);
        camObj.getWorldPosition(camWorldPos);
      }

      state.peers.forEach((peer, id) => {
        // Limpiar avatares inactivos si una pestaña móvil se congeló sin avisar
        if (Date.now() - peer.lastSeen > 25000) {
          removePeerAvatar(id);
          return;
        }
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

  /* ---------- Envío de posición y mirada ---------- */
  function startPoseLoop() {
    if (state.poseTimer) clearInterval(state.poseTimer);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    let lastHeartbeat = 0;

    state.poseTimer = setInterval(() => {
      if (!state.myPlayerRef) return;
      const now = Date.now();
      const camObj = getActiveCameraObject();
      if (!camObj) return;

      camObj.updateMatrixWorld(true);
      camObj.getWorldPosition(wp);
      camObj.getWorldQuaternion(wq);
      euler.setFromQuaternion(wq, 'YXZ');

      // Si estamos solos, solo enviamos un latido cada 6s para mantener la presencia
      if (state.peers.size === 0) {
        if (now - lastHeartbeat > 6000) {
          lastHeartbeat = now;
          state.myPlayerRef.update({ lastSeen: now }).catch(() => {});
        }
        return;
      }

      const pose = {
        x: +wp.x.toFixed(2),
        y: +wp.y.toFixed(2),
        z: +wp.z.toFixed(2),
        yaw: +euler.y.toFixed(2),
        pitch: +euler.x.toFixed(2),
        lastSeen: now
      };

      const sig = `${pose.x},${pose.y},${pose.z},${pose.yaw},${pose.pitch}`;
      if (sig === state.lastPoseSent && now - lastHeartbeat < 5000) return;
      state.lastPoseSent = sig;
      lastHeartbeat = now;

      state.myPlayerRef.update(pose).catch(() => {});
    }, 100);
  }

  /* ---------- Escucha automática de clics en módulos de cualquier sala ---------- */
  function attachAutoModuleSync(sceneEl) {
    const tmpPos = new THREE.Vector3();

    sceneEl.addEventListener('click', (e) => {
      if (e.detail && e.detail._fromRemote) return;
      const target = e.target;
      if (!target || target === sceneEl || !target.object3D) return;
      if (target._mpReplaying) return;
      if (target.closest && target.closest('#mp-avatars-root')) return;

      const tag = target.tagName ? target.tagName.toLowerCase() : '';
      if (tag === 'a-sky' || tag === 'a-camera' || tag === 'a-scene') return;

      const domPath = getElementDomPath(target);
      if (!domPath) return;

      const now = Date.now();
      if (domPath === state.lastClickSig && now - state.lastClickTime < 140) return;
      state.lastClickSig = domPath;
      state.lastClickTime = now;

      target.object3D.getWorldPosition(tmpPos);
      if (state.eventsRef && state.peers.size > 0) {
        state.eventsRef.push({
          actor: state.myId,
          domPath,
          pos: { x: +tmpPos.x.toFixed(2), y: +tmpPos.y.toFixed(2), z: +tmpPos.z.toFixed(2) },
          ts: now
        }).catch(() => {});
      }
    });
  }

  /* ---------- API Pública: window.EgibideMP ---------- */
  window.EgibideMP = {
    async init(options = {}) {
      if (state.started) return;

      const sceneEl = document.querySelector('a-scene');
      if (!sceneEl) return;
      state.started = true;
      state.sceneEl = sceneEl;

      try {
        await ensureFirebase();
      } catch (err) {
        console.warn('[EgibideMP] Sin conexión con Firebase:', err);
        return;
      }

      const startInScene = () => {
        state.initTime = Date.now();
        if (options.playerName) state.myName = options.playerName;

        state.avatarsRoot = document.createElement('a-entity');
        state.avatarsRoot.setAttribute('id', 'mp-avatars-root');
        sceneEl.appendChild(state.avatarsRoot);

        if (!firebase.apps.length) {
          firebase.initializeApp(FIREBASE_CONFIG);
        }
        state.db = firebase.database();

        const decodedPath = decodeURIComponent(location.pathname || '');
        const parts = decodedPath.split('/').filter(Boolean);
        const roomRaw = parts.slice(-2).join('_').replace(/\.html$/i, '') || 'sala';
        const roomSlug = (options.roomId || roomRaw).replace(/[.#$\[\]\/]/g, '_');
        const groupParam = (new URLSearchParams(location.search).get('grupo') || 'publica').replace(/[.#$\[\]\/]/g, '_');

        state.roomRef = state.db.ref(`salas/${groupParam}/${roomSlug}`);
        state.playersRef = state.roomRef.child('jugadores');
        state.eventsRef = state.roomRef.child('eventos');
        state.modulesRef = state.roomRef.child('modulos');
        state.myPlayerRef = state.playersRef.child(state.myId);

        state.playersRef.once('value').then((snap) => {
          // Limpiar jugadores fantasmas viejos si la sala quedó abandonada
          let activeOthers = 0;
          const now = Date.now();
          snap.forEach((child) => {
            const v = child.val() || {};
            if (v.lastSeen && now - v.lastSeen > 25000) {
              child.ref.remove().catch(() => {});
            } else if (child.key !== state.myId) {
              activeOthers++;
            }
          });

          if (activeOthers === 0) {
            state.eventsRef.remove().catch(() => {});
            state.modulesRef.remove().catch(() => {});
          }

          const camObj = getActiveCameraObject();
          const wp = new THREE.Vector3(0, 1.6, 0);
          if (camObj) {
            camObj.updateMatrixWorld(true);
            camObj.getWorldPosition(wp);
          }

          const connectedRef = state.db.ref('.info/connected');
          connectedRef.on('value', (connSnap) => {
            if (connSnap.val() !== true) return;
            state.myPlayerRef.onDisconnect().remove();
            state.myPlayerRef.set({
              name: state.myName,
              color: state.myColor,
              x: +wp.x.toFixed(2),
              y: +wp.y.toFixed(2),
              z: +wp.z.toFixed(2),
              yaw: 0,
              pitch: 0,
              lastSeen: Date.now()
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

          // Eventos de interacción automática en cualquier módulo
          state.eventsRef.limitToLast(25).on('child_added', (child) => {
            const val = child.val();
            if (!val || val.actor === state.myId) return;
            const peer = state.peers.get(val.actor);
            const isRecent = !val.ts || (Date.now() - val.ts < 8000);
            if (peer && val.pos && isRecent) {
              spawnRemoteBeam(peer, val.pos);
            }
            if (val.domPath) {
              const targetEl = findElementByDomPath(val.domPath);
              if (targetEl) {
                targetEl._mpReplaying = true;
                setTimeout(() => { targetEl._mpReplaying = false; }, 120);
                if (typeof targetEl.emit === 'function') {
                  targetEl.emit('click', { _fromRemote: true }, true);
                } else {
                  targetEl.dispatchEvent(new CustomEvent('click', { bubbles: true, detail: { _fromRemote: true } }));
                }
              }
            }
          });

          // Compatibilidad con módulos personalizados (como isla-albores-vr.html)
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
          startPoseLoop();
        });

        window.addEventListener('beforeunload', () => {
          if (state.myPlayerRef) state.myPlayerRef.remove();
        });
      };

      if (sceneEl.hasLoaded) {
        startInScene();
      } else {
        sceneEl.addEventListener('loaded', startInScene, { once: true });
      }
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
