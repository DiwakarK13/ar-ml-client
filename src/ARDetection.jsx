import { useEffect, useRef } from "react";

export default function ARDetection() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const API_URL =
    "https://detect.roboflow.com/statue-detection-tmdej/1?api_key=KAN54sSsS9hcd9xXNavl";

  useEffect(() => {
    startCamera();
  }, []);

  // 🎥 START CAMERA (rear cam)
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment", // rear camera (important)
        },
        audio: false,
      });

      videoRef.current.srcObject = stream;

      // 🔥 IMPORTANT FIX → use onplaying (mobile safe)
      videoRef.current.onplaying = () => {
        console.log("VIDEO STARTED");
        startLoop();
      };
    } catch (err) {
      console.error("Camera error:", err);
    }
  };

  // 🔁 LOOP (better than setInterval)
  const startLoop = () => {
    const run = async () => {
      await detect();
      setTimeout(run, 1200); // adjust speed here
    };
    run();
  };

  // 🧠 DETECTION
  const detect = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || video.readyState !== 4) return;

    const ctx = canvas.getContext("2d");

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    ctx.drawImage(video, 0, 0);

    // ✅ convert to base64
    const base64 = canvas.toDataURL("image/jpeg");

    console.log("CALLING API...");

    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: base64,
      });

      const data = await res.json();

      console.log("RESPONSE:", data);

      drawBoxes(ctx, data.predictions);
    } catch (err) {
      console.error("API ERROR:", err);
    }
  };

  // 📦 DRAW BOXES
  const drawBoxes = (ctx, predictions) => {
    if (!predictions) return;

    ctx.lineWidth = 3;
    ctx.font = "16px Arial";

    predictions.forEach((p) => {
      const x = p.x - p.width / 2;
      const y = p.y - p.height / 2;

      // color based on class
      if (p.class === "fist") {
        ctx.strokeStyle = "yellow";
      } else if (p.class === "shoe") {
        ctx.strokeStyle = "red";
      } else {
        ctx.strokeStyle = "lime";
      }

      ctx.strokeRect(x, y, p.width, p.height);

      // label
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(`${p.class} (${Math.round(p.confidence * 100)}%)`, x, y - 5);
    });
  };

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{ width: "100%" }}
      />

      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
        }}
      />
    </div>
  );
}
