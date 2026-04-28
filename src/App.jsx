import { useEffect, useRef } from "react";
import { hasWorldAnchors, isXRReady, queueWorldAnchor, startXR } from "./xr";

// const API_URL = "http://127.0.0.1:8000/detect";
const API_URL = "https://ar-ml-backend.onrender.com/detect";
const USE_8TH_WALL = import.meta.env.VITE_USE_8TH_WALL === "true";

export default function App() {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const overlayRef = useRef(null);
  const isDetecting = useRef(false);
  const lastPredictionsRef = useRef([]);
  const lastDetectionAtRef = useRef(0);
  const tracksRef = useRef([]);
  const nextTrackIdRef = useRef(1);
  const animationTickRef = useRef(0);
  const renderLoopIdRef = useRef(null);
  const frameMetaRef = useRef({ vw: 0, vh: 0 });
  const lastQueuedAnchorAtRef = useRef({ fist: 0, shoe: 0 });

  const mapPredictions = (predictions, vw, vh) => {
    if (!predictions || predictions.length === 0) return [];

    const fits = (arr) =>
      arr.reduce(
        (count, p) =>
          p.x >= 0 && p.x <= vw && p.y >= 0 && p.y <= vh ? count + 1 : count,
        0,
      );

    const asIs = predictions.map((p) => ({ ...p }));

    // Server coordinates occasionally arrive rotated; handle both directions.
    const rotateClockwiseToVideo = predictions.map((p) => ({
      ...p,
      x: p.y,
      y: vh - p.x,
      width: p.height,
      height: p.width,
    }));

    const rotateCounterClockwiseToVideo = predictions.map((p) => ({
      ...p,
      x: vw - p.y,
      y: p.x,
      width: p.height,
      height: p.width,
    }));

    const candidates = [
      asIs,
      rotateClockwiseToVideo,
      rotateCounterClockwiseToVideo,
    ];

    return candidates.reduce((best, current) =>
      fits(current) > fits(best) ? current : best,
    );
  };

  useEffect(() => {
    if (USE_8TH_WALL) {
      // Optional: enable only when 8th Wall project/app key is configured.
      startXR().catch((err) => console.warn("XR start skipped:", err));
    }

    startCamera();
    startDetectionLoop();
    startRenderLoop();

    return () => {
      if (renderLoopIdRef.current) {
        cancelAnimationFrame(renderLoopIdRef.current);
      }
    };
  }, []);

  const startCamera = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "environment",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    videoRef.current.srcObject = stream;

    videoRef.current.onloadedmetadata = () => {
      videoRef.current.play();
    };
  };

  const startDetectionLoop = () => {
    const run = async () => {
      if (!isDetecting.current) {
        await detect();
      }
      // Slower polling reduces confidence jitter/flicker on static scenes.
      setTimeout(run, 900);
    };
    run();
  };

  const detect = async () => {
    const video = videoRef.current;
    const canvas = captureCanvasRef.current;

    if (!video || video.readyState !== 4) return;

    isDetecting.current = true;

    const ctx = canvas.getContext("2d");

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    canvas.width = vw;
    canvas.height = vh;

    ctx.drawImage(video, 0, 0, vw, vh);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg"),
    );

    const formData = new FormData();
    formData.append("file", blob, "frame.jpg");

    try {
      const res = await fetch(API_URL, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) throw new Error();

      const data = await res.json();

      console.log("PREDICTIONS:", data.predictions);

      const mappedPredictions = mapPredictions(data.predictions, vw, vh);
      frameMetaRef.current = { vw, vh };
      if (mappedPredictions.length > 0) {
        lastPredictionsRef.current = mappedPredictions;
        lastDetectionAtRef.current = Date.now();
      }
    } catch (err) {
      console.error(err);
    } finally {
      isDetecting.current = false;
    }
  };

  const toScreenRect = (prediction, scale, offsetX, offsetY) => {
    const x = prediction.x * scale + offsetX;
    const y = prediction.y * scale + offsetY;
    const w = prediction.width * scale;
    const h = prediction.height * scale;
    return { x, y, w, h };
  };

  const drawFistRays = (ctx, x, y, pulse, confidence) => {
    const rayCount = 12;
    const baseLen = 26 + confidence * 30 + pulse * 10;
    for (let i = 0; i < rayCount; i += 1) {
      const angle = (Math.PI * 2 * i) / rayCount + pulse * 0.2;
      const inner = 8 + pulse * 3;
      const outer = inner + baseLen + ((i % 2) * 8 - 4);
      const x1 = x + Math.cos(angle) * inner;
      const y1 = y + Math.sin(angle) * inner;
      const x2 = x + Math.cos(angle) * outer;
      const y2 = y + Math.sin(angle) * outer;

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = 2 + confidence * 4;
      ctx.strokeStyle = "rgba(255, 235, 90, 0.92)";
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(x, y, 6 + pulse * 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 245, 170, 0.95)";
    ctx.fill();
  };

  const drawShoePlant = (ctx, x, y, h, pulse, confidence) => {
    const growth = Math.min(1, 0.45 + confidence + pulse * 0.25);
    const stemHeight = Math.max(22, h * (0.7 + growth));
    const stemTopY = y - stemHeight;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 8, y - stemHeight * 0.5, x, stemTopY);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(35, 180, 80, 0.95)";
    ctx.stroke();

    const leaf = (offsetY, dir) => {
      ctx.beginPath();
      ctx.ellipse(
        x + dir * (10 + pulse * 2),
        y - offsetY,
        10 + confidence * 6,
        5 + confidence * 2,
        dir > 0 ? -0.5 : 0.5,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = "rgba(45, 200, 90, 0.92)";
      ctx.fill();
    };

    leaf(stemHeight * 0.32, 1);
    leaf(stemHeight * 0.55, -1);

    ctx.beginPath();
    ctx.arc(x, stemTopY, 8 + confidence * 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(68, 220, 110, 0.95)";
    ctx.fill();
  };

  const drawScene = (ctx, predictions, vw, vh, cw, ch) => {
    // Use CSS cover math against actual rendered container.
    const videoAspect = vw / vh;
    const screenAspect = cw / ch;

    let scale;
    let offsetX = 0;
    let offsetY = 0;

    if (videoAspect > screenAspect) {
      scale = ch / vh;
      offsetX = (cw - vw * scale) / 2;
    } else {
      scale = cw / vw;
      offsetY = (ch - vh * scale) / 2;
    }

    const pulse = (Math.sin(animationTickRef.current * 0.08) + 1) / 2;

    const queueAnchorCandidate = (className, xNorm, yNorm, confidence) => {
      if (!USE_8TH_WALL || !isXRReady()) return;
      const now = Date.now();
      const last = lastQueuedAnchorAtRef.current[className] || 0;
      if (now - last < 1000) return;
      lastQueuedAnchorAtRef.current[className] = now;
      queueWorldAnchor({ className, xNorm, yNorm, confidence });
    };

    // Raw XR canvas is hidden, so keep rendering effects on this overlay.
    const xrLocked = false;

    predictions.forEach((p) => {
      if (p.confidence < 0.15) return;
      const { x, y, w, h } = toScreenRect(p, scale, offsetX, offsetY);
      const top = y - h / 2;
      const xNorm = x / cw;
      const yNorm = y / ch;

      if (p.class === "fist" || p.class === "shoe") {
        queueAnchorCandidate(p.class, xNorm, yNorm, p.confidence);
      }

      if (xrLocked) return;

      if (p.class === "fist") {
        drawFistRays(ctx, x, top, pulse, p.confidence);
      }

      if (p.class === "shoe") {
        drawShoePlant(ctx, x, y + h / 2, h, pulse, p.confidence);
      }
    });
  };

  const renderFrame = () => {
    const canvas = overlayRef.current;
    const container = containerRef.current;
    const videoEl = videoRef.current;
    if (!canvas || !container || !videoEl) {
      renderLoopIdRef.current = requestAnimationFrame(renderFrame);
      return;
    }
    const ctx = canvas.getContext("2d");

    const rect = container.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, cw, ch);

    const now = Date.now();
    const recentPredictions =
      now - lastDetectionAtRef.current < 2500 ? lastPredictionsRef.current : [];

    const { vw, vh } = frameMetaRef.current;
    if (recentPredictions.length > 0 && vw > 0 && vh > 0) {
      drawScene(ctx, recentPredictions, vw, vh, cw, ch);
    }

    animationTickRef.current += 1;
    renderLoopIdRef.current = requestAnimationFrame(renderFrame);
  };

  const startRenderLoop = () => {
    if (renderLoopIdRef.current) cancelAnimationFrame(renderLoopIdRef.current);
    renderLoopIdRef.current = requestAnimationFrame(renderFrame);
  };

  return (
    <div
      ref={containerRef}
      style={{ width: "100vw", height: "100vh", position: "fixed", inset: 0 }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          // Keep native camera feed visible; XR canvas overlays anchored effects.
          display: "block",
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          zIndex: 1,
        }}
      />

      <canvas
        id="xr-canvas"
        style={{
          // Hide raw XR render surface to prevent black top-left artifact.
          display: "none",
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          zIndex: 2,
          opacity: 1,
          background: "transparent",
          mixBlendMode: "normal",
          pointerEvents: "none",
        }}
      />

      <canvas ref={captureCanvasRef} style={{ display: "none" }} />

      <canvas
        ref={overlayRef}
        style={{
          // XR canvas is intentionally hidden, so keep this overlay visible.
          display: "block",
          position: "absolute",
          inset: 0,
          zIndex: 3,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
