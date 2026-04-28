import { XR8Promise } from "@8thwall/engine-binary";

const xrRuntimeState = window.__XR_RUNTIME_STATE__ || {
  started: false,
  ready: false,
  running: false,
};
window.__XR_RUNTIME_STATE__ = xrRuntimeState;

let xrStarted = xrRuntimeState.started;
let xrReady = xrRuntimeState.ready;
let xrScene = null;
const pendingPlacements = [];
const worldAnchors = [];
const lastPlacedAtByClass = { fist: 0, shoe: 0 };

const MAX_ANCHORS_PER_CLASS = 1;
const MIN_PLACE_GAP_MS = 900;

const syncDebugState = () => {
  xrRuntimeState.started = xrStarted;
  xrRuntimeState.ready = xrReady;
  xrRuntimeState.running = xrRuntimeState.running || xrRuntimeState.ready;
  window.__AR_DEBUG__ = {
    using8thWall: xrStarted,
    xrReady,
    xrRunning: xrRuntimeState.running,
    anchorsCount: worldAnchors.length,
    anchorsByClass: worldAnchors.reduce((acc, a) => {
      acc[a.className] = (acc[a.className] || 0) + 1;
      return acc;
    }, {}),
  };
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const getHitPosition = (hit) => {
  if (!hit) return null;
  if (hit.position) return hit.position;
  if (hit.point) return hit.point;
  if (Array.isArray(hit) && hit.length >= 3) {
    return { x: hit[0], y: hit[1], z: hit[2] };
  }
  return null;
};

const fallbackWorldPosition = (xNorm, yNorm) => {
  if (!xrScene?.camera) return null;
  const nx = clamp01(xNorm) * 2 - 1;
  const ny = 1 - clamp01(yNorm) * 2;
  const v = new THREE.Vector3(nx, ny, 0.5);
  v.unproject(xrScene.camera);
  const dir = v.sub(xrScene.camera.position).normalize();
  const distanceMeters = 2.2;
  return xrScene.camera.position.clone().add(dir.multiplyScalar(distanceMeters));
};

const createFistAnchorMesh = () => {
  const group = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xffef8a }),
  );
  group.add(core);

  const rayMaterial = new THREE.LineBasicMaterial({ color: 0xffe032 });
  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12;
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(Math.cos(angle) * 0.04, Math.sin(angle) * 0.04, 0),
      new THREE.Vector3(Math.cos(angle) * 0.17, Math.sin(angle) * 0.17, 0),
    ]);
    const line = new THREE.Line(geometry, rayMaterial);
    group.add(line);
  }

  return group;
};

const createShoeAnchorMesh = () => {
  const group = new THREE.Group();

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.22, 8),
    new THREE.MeshBasicMaterial({ color: 0x2eb75a }),
  );
  stem.position.y = 0.11;
  group.add(stem);

  const leafL = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x4cdc78 }),
  );
  leafL.scale.set(1.5, 0.6, 0.5);
  leafL.position.set(-0.045, 0.14, 0);
  group.add(leafL);

  const leafR = leafL.clone();
  leafR.position.x = 0.045;
  group.add(leafR);

  const bloom = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x89f5a8 }),
  );
  bloom.position.y = 0.23;
  group.add(bloom);

  return group;
};

const placeQueuedAnchors = (XR8) => {
  if (!xrScene || pendingPlacements.length === 0) return;

  const now = Date.now();
  const toPlace = pendingPlacements.splice(0, pendingPlacements.length);

  toPlace.forEach((placement) => {
    const { className, xNorm, yNorm } = placement;
    if (now - (lastPlacedAtByClass[className] || 0) < MIN_PLACE_GAP_MS) return;

    const classAnchors = worldAnchors.filter((a) => a.className === className);
    if (classAnchors.length >= MAX_ANCHORS_PER_CLASS) return;

    let hits = [];
    try {
      hits =
        XR8.XrController.hitTest(clamp01(xNorm), clamp01(yNorm), [
          "FEATURE_POINT",
        ]) || [];
    } catch {
      return;
    }

    const hitPos = hits.length ? getHitPosition(hits[0]) : null;
    const fallbackPos = fallbackWorldPosition(xNorm, yNorm);
    const finalPos = hitPos || fallbackPos;
    if (!finalPos) return;

    const mesh =
      className === "fist" ? createFistAnchorMesh() : createShoeAnchorMesh();
    mesh.position.set(finalPos.x, finalPos.y, finalPos.z);

    xrScene.scene.add(mesh);
    worldAnchors.push({
      className,
      mesh,
      createdAt: now,
    });
    lastPlacedAtByClass[className] = now;
    syncDebugState();
    console.info(
      `[AR] 8thWall anchor placed: ${className} (${worldAnchors.length} total)`,
    );
  });
};

export const startXR = async () => {
  if (xrStarted || xrRuntimeState.running) {
    xrStarted = true;
    xrReady = true;
    syncDebugState();
    return;
  }
  xrStarted = true;
  syncDebugState();
  console.info("[AR] 8thWall start requested");

  const XR8 = await XR8Promise;
  xrScene = XR8.Threejs?.xrScene ? XR8.Threejs.xrScene() : xrScene;

  try {
    XR8.XrController.configure({
      disableWorldTracking: false,
      cameraConfig: {
        direction: XR8.XrConfig.camera().BACK,
      },
      preferredVideoTextureSize: 1280,
    });
  } catch (err) {
    const message = String(err?.message || err);
    if (message.includes("before calling XR8.run")) {
      xrReady = true;
      xrRuntimeState.running = true;
      syncDebugState();
      console.info("[AR] XR already running (HMR-safe reuse)");
      return;
    }
    throw err;
  }

  const worldAnchorModule = {
    name: "world-anchor-effects",
    onStart: () => {
      xrScene = XR8.Threejs.xrScene();
      if (xrScene?.renderer) {
        xrScene.renderer.setClearColor(0x000000, 0);
      }
      xrReady = true;
      xrRuntimeState.running = true;
      syncDebugState();
      console.info("[AR] 8thWall XR ready");
    },
    onUpdate: () => {
      placeQueuedAnchors(XR8);
      const t = performance.now() * 0.0016;
      worldAnchors.forEach((a, i) => {
        const pulse = 1 + 0.12 * Math.sin(t + i * 0.7);
        a.mesh.scale.set(pulse, pulse, pulse);
        a.mesh.rotation.y += 0.01;
      });
    },
  };

  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(),
    XR8.Threejs.pipelineModule(),
    XR8.XrController.pipelineModule(),
    worldAnchorModule,
  ]);

  XR8.run({
    canvas: document.getElementById("xr-canvas"),
    allowedDevices: XR8.XrConfig.device().ANY,
  });
};

export const isXRReady = () => xrReady;
export const hasWorldAnchors = () => worldAnchors.length > 0;

export const queueWorldAnchor = ({ className, xNorm, yNorm, confidence }) => {
  if (!xrReady) return;
  if (!className || confidence < 0.15) return;
  pendingPlacements.push({ className, xNorm, yNorm });
};
