import { useEffect, useRef } from "react";

const API_URL = "https://unclasp-zealous-thievish.ngrok-free.dev/detect";

export default function App() {
  const videoRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const overlayRef = useRef(null);
  const isDetecting = useRef(false);

  useEffect(() => {
    startCamera();
    startDetectionLoop();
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
      setTimeout(run, 800);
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

      drawBoxes(data.predictions, vw, vh);
    } catch (err) {
      console.error(err);
    } finally {
      isDetecting.current = false;
    }
  };

  const drawBoxes = (predictions, vw, vh) => {
    const canvas = overlayRef.current;
    const ctx = canvas.getContext("2d");

    const cw = window.innerWidth;
    const ch = window.innerHeight;

    canvas.width = cw;
    canvas.height = ch;

    ctx.clearRect(0, 0, cw, ch);

    if (!predictions || predictions.length === 0) return;

    const videoAspect = vw / vh;
    const screenAspect = cw / ch;

    let scale,
      offsetX = 0,
      offsetY = 0;

    if (videoAspect > screenAspect) {
      scale = ch / vh;
      offsetX = (cw - vw * scale) / 2;
    } else {
      scale = cw / vw;
      offsetY = (ch - vh * scale) / 2;
    }

    predictions.forEach((p) => {
      if (p.confidence < 0.1) return;

      const x = p.x * scale + offsetX;
      const y = p.y * scale + offsetY;
      const w = p.width * scale;
      const h = p.height * scale;

      ctx.strokeStyle =
        p.class === "fist" ? "yellow" : p.class === "shoe" ? "red" : "lime";

      ctx.lineWidth = 4;
      ctx.strokeRect(x - w / 2, y - h / 2, w, h);

      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = "18px Arial";
      ctx.fillText(
        `${p.class} ${Math.round(p.confidence * 100)}%`,
        x - w / 2,
        y - h / 2 - 6,
      );
    });
  };

  return (
    <div style={{ width: "100vw", height: "100vh", position: "fixed" }}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          minWidth: "100vw",
          minHeight: "100vh",
          width: "auto",
          height: "auto",
          objectFit: "cover",
        }}
      />

      <canvas ref={captureCanvasRef} style={{ display: "none" }} />

      <canvas
        ref={overlayRef}
        style={{
          position: "absolute",
          width: "100vw",
          height: "100vh",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
