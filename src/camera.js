const SDK = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export function createCamera() {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  let detector, stream;
  let generation = 0;
  let frameTime = -1;
  let sampleTime = -Infinity;
  let positions = [];

  function stop() {
    generation++;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    detector?.close();
    detector = null;
    positions = [];
    sampleTime = -Infinity;
    frameTime = -1;
  }

  async function start() {
    stop();
    const run = generation;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('请通过 localhost 或 HTTPS 打开页面。');
    const input = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      width: { ideal: 640 }, height: { ideal: 480 },
    } });
    if (run !== generation) {
      input.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = input;
    video.srcObject = input;
    await video.play();
    const { FilesetResolver, PoseLandmarker } = await import(SDK + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(SDK + '/wasm');
    if (run !== generation) return;
    const model = await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: 'VIDEO',
      numPoses: 2,
    });
    if (run !== generation) model.close();
    else detector = model;
  }

  function read(now) {
    if (stream && stream.getVideoTracks().every((track) => track.readyState === 'ended')) {
      throw new Error('摄像头已断开。');
    }
    if (detector && video.readyState >= 2 && now - sampleTime >= 100 && video.currentTime !== frameTime) {
      frameTime = video.currentTime;
      sampleTime = now;
      positions = detector.detectForVideo(video, now).landmarks.flatMap((pose) => {
        const hips = [pose[23], pose[24]];
        if (!hips.every((hip) => hip && hip.visibility >= 0.5 && hip.x >= 0 && hip.x <= 1)) return [];
        return [1 - (hips[0].x + hips[1].x) / 2];
      }).sort((a, b) => a - b);
    }
    return now - sampleTime <= 500 ? positions : [];
  }

  return { start, stop, read };
}
