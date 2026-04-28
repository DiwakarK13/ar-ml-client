export const initPose = () => {
  const pose = new window.Pose({
    locateFile: (file) =>
      `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
  });

  pose.setOptions({
    modelComplexity: 1,
    smoothLandmarks: true,
  });

  pose.onResults((results) => {
    if (results.poseLandmarks) {
      const wrist = results.poseLandmarks[16];
      const shoulder = results.poseLandmarks[12];

      if (wrist.y < shoulder.y) {
        console.log("Hand Raised");
      }
    }
  });

  return pose;
};
