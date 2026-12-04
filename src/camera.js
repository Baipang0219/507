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
  let people = [];

  function stop() {
    generation++;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    detector?.close();
    detector = null;
    people = [];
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
    if (detector && video.readyState >= 2 && now - sampleTime >= 66 && video.currentTime !== frameTime) {
      frameTime = video.currentTime;
      sampleTime = now;
      const visible = (point) => point && point.visibility >= 0.5
        && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
      people = detector.detectForVideo(video, now).landmarks.flatMap((pose) => {
        const hips = [pose[23], pose[24]];
        const shoulders = [pose[11], pose[12]];
        const center = hips.every(visible) ? hips : shoulders;
        if (!center.every(visible)) return [];
        const x = 1 - (center[0].x + center[1].x) / 2;
        const wrists = [pose[15], pose[16]].map((point) => (
          visible(point) ? { x: 1 - point.x, y: point.y } : null
        ));
        return [{ x, wrists }];
      }).sort((a, b) => a.x - b.x);
    }
    return now - sampleTime <= 500 ? people : [];
  }

  return { start, stop, read };
}
