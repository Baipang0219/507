/* =========================================================================
   相变 · 雪线  /  PHASE CHANGE · SNOWLINE
   距离触发式气泵投影 —— 双人同屏网页版
   -------------------------------------------------------------------------
   1 常量 / 色板      2 渲染器·相机·环境     3 环形展厅
   4 冰晶气泵装置      5 雪                    6 两位观众
   7 输入·距离·温度    8 声音                  9 主循环
   ========================================================================= */

import * as THREE from 'three';

/* ---------------------------------------------------------------- 1 常量 */
const ROOM = { R: 6.0, H: 4.0 };
const CAM_Z = 5.55;

/* 参考图取色。三段：冷 / 过渡 / 暖 */
const P = {
  cold: { top: 0x0e1730, haze: 0x2d477e, floor: 0x3a4f7d, glow: 0x9fbfee, snow: 0xcfe4ff },
  mid:  { top: 0x1a1830, haze: 0x3a2f5e, floor: 0x4a3a6b, glow: 0xc06d74, snow: 0xefe6ff },
  warm: { top: 0x141226, haze: 0x2a2342, floor: 0x4d3355, glow: 0xff9d60, snow: 0xffd8c0 },
};
const COL = {};
for (const k in P) {
  COL[k] = {};
  for (const j in P[k]) COL[k][j] = new THREE.Color(P[k][j]);
}

const params = new URLSearchParams(location.search);
let LOCK_T = params.has('t') ? parseFloat(params.get('t')) : null;
const CLEAN = params.has('clean');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

const cur = {
  top: new THREE.Color(), haze: new THREE.Color(),
  floor: new THREE.Color(), glow: new THREE.Color(), snow: new THREE.Color(),
};
function paletteAt(t) {
  const seg = t < 0.5 ? [COL.cold, COL.mid, t / 0.5] : [COL.mid, COL.warm, (t - 0.5) / 0.5];
  for (const k in cur) cur[k].copy(seg[0][k]).lerp(seg[1][k], seg[2]);
  return cur;
}

/* ------------------------------------------------------- 2 渲染器·场景 */
const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  document.getElementById('fallback').style.display = 'grid';
  throw e;
}
if (!renderer.capabilities.isWebGL2) document.getElementById('fallback').style.display = 'grid';

const DPR = Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
if ('transmissionResolutionScale' in renderer) renderer.transmissionResolutionScale = 0.5;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x05070e, 0.035);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 80);
camera.position.set(0, 1.58, CAM_Z);
camera.lookAt(0, 1.45, 0);

/* 像素/米 的换算（1 米处的高度像素数），用于按物理尺寸画粒子 */
let PX_SCALE = (innerHeight * DPR) / (2 * Math.tan((camera.fov * Math.PI) / 360));

/* 程序化环境贴图：给冰晶折射用，避免死黑 */
function makeEnv() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.00, '#04060f');
  g.addColorStop(0.40, '#122043');
  g.addColorStop(0.58, '#4d6699');
  g.addColorStop(0.76, '#a9bcd6');
  g.addColorStop(1.00, '#e8f0fa');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 7; i++) {
    const px = Math.random() * 512, py = 60 + Math.random() * 90, r = 24 + Math.random() * 60;
    const rg = x.createRadialGradient(px, py, 0, px, py, r);
    rg.addColorStop(0, 'rgba(255,244,232,.55)');
    rg.addColorStop(1, 'rgba(255,244,232,0)');
    x.fillStyle = rg; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(tex).texture;
  pm.dispose(); tex.dispose();
  return env;
}
scene.environment = makeEnv();
scene.environmentIntensity = 0.9;

/* ------------------------------------------------------------ 共享 uniform */
const U = {
  uTime: { value: 0 },
  uTemp: { value: 0 },
  uFocus: { value: new THREE.Vector2(0, 1.5) },
  uTop: { value: new THREE.Color() },
  uHaze: { value: new THREE.Color() },
  uFloor: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uSnow: { value: new THREE.Color() },
  uDPR: { value: DPR },
  uPxScale: { value: PX_SCALE },
  uMid: { value: new THREE.Vector2(0, 1.5) },
  uAxis: { value: new THREE.Vector2(1, 0) },
  uSeam: { value: 1.05 },
  uPos0: { value: new THREE.Vector2() },
  uPos1: { value: new THREE.Vector2() },
  uDev: { value: 0 },
  uPuff: { value: 0 },
  uPuffPh: { value: 0 },
  uSnowB: { value: new THREE.Color() },
  uVel0: { value: new THREE.Vector2(0, -1) },
  uVel1: { value: new THREE.Vector2(0, -1) },

};

const NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p){
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return s;
  }
`;

const SURF_VERT = `
  varying vec3 vWorld;
  void main(){
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SURF_COMMON = `
  precision highp float;
  varying vec3 vWorld;
  uniform float uTime, uTemp;
  uniform vec2 uFocus;
  uniform vec2 uMid, uAxis;
  uniform vec2 uPos0, uPos1;
  uniform float uSeam, uDev;
  uniform vec3 uTop, uHaze, uFloor, uGlow, uSnow;
  ${NOISE}
  /* 两人之间的中线：一条会慢慢合拢的"雪线" */
  float seamLine(vec3 w, float wdt){
    float sd = abs(dot(w.xz - uMid, uAxis));
    return 1.0 - smoothstep(0.0, wdt, sd);
  }
  vec3 fogIt(vec3 c, vec3 w){
    float d = length(w - cameraPosition);
    float f = 1.0 - exp(-pow(d * 0.058, 2.4));
    return mix(c, uHaze * 0.5, clamp(f, 0.0, 0.6));
  }
`;

/* 墙：暗室，光只从地面往上爬；细密的霜，不高反差 */
const WALL_FRAG = SURF_COMMON + `
  void main(){
    float ang = atan(vWorld.z, vWorld.x) + 1.5707963;
    float u = fract(ang / 6.2831853);
    float h = clamp(vWorld.y / 4.0, 0.0, 1.0);

    vec3 col = uTop * 0.11 + uHaze * 0.05;
    float lit = pow(1.0 - h, 2.2);
    col += (uFloor * 0.20 + mix(uGlow, uSnow, 0.16) * (0.02 + 0.11 * uTemp)) * lit;

    /* 墙脚的雪堆 */
    float bank = smoothstep(0.30, 0.0, h);
    col += uSnow * pow(bank, 1.6) * (0.055 + 0.05 * uTemp);

    /* 顺着墙往下垂的冰挂/霜须 */
    float hang = fbm(vec2(u * 160.0, h * 3.4 + uTime * 0.01));
    float drape = pow(1.0 - abs(hang * 2.0 - 1.0), 6.0) * smoothstep(1.0, 0.25, h);
    float clump = fbm(vec2(u * 8.0, 0.5));
    col += uSnow * drape * smoothstep(0.32, 0.78, clump) * 0.075;

    /* 霜：高频、低反差 */
    float f1 = fbm(vec2(u * 90.0, h * 18.0 + uTime * 0.02));
    float frost = smoothstep(0.58, 0.92, f1);
    float f2 = fbm(vec2(u * 240.0, h * 44.0 - uTime * 0.05));
    float streak = pow(1.0 - abs(f2 * 2.0 - 1.0), 8.0) * 0.5;

    float d = length(vWorld.xz - uFocus);
    float spread = pow(1.0 - smoothstep(1.0, 6.6, d), 0.7);

    vec3 tint = mix(uSnow, mix(uGlow, uHaze * 2.2, 0.45), uTemp * 0.8);
    col += tint * (frost * 0.05 + streak * 0.04) * (0.35 + 0.65 * spread);

    float lineMask = pow(seamLine(vWorld, 0.26), 2.0);
    float brk = 0.4 + 0.6 * vnoise(vec2(vWorld.y * 7.0, uTime * 0.06));
    float fade = 1.0 - smoothstep(0.9, 3.6, vWorld.y);
    col += uSnow * lineMask * brk * 0.075 * fade * smoothstep(0.0, 0.55, uSeam) * (1.0 - uTemp * 0.75);
    gl_FragColor = vec4(fogIt(col, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* 地：一开始是一潭水（两个人的涟漪），随距离慢慢结冰、再落成雪；雪上留下脚印 */
const FLOOR_FRAG = SURF_COMMON + `
  uniform vec2 uVel0, uVel1;

  float footPrint(vec2 XZ, vec2 c, float ang, float side){
    vec2 rel = XZ - c;
    if (abs(rel.x) > 0.6 || abs(rel.y) > 0.6) return 0.0;
    float sa = sin(ang), ca = cos(ang);
    vec2 lp = vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
    lp.x -= side * 0.085;
    float body = 1.0 - smoothstep(0.72, 1.0, length(vec2(lp.x / 0.058, lp.y / 0.120)));
    float toe  = 1.0 - smoothstep(0.68, 1.0, length(vec2(lp.x / 0.072, (lp.y - 0.050) / 0.050)));
    return clamp(max(body, toe * 0.92), 0.0, 1.0);
  }

  /* 沿着这个人的朝向，往后铺一串脚印（左右交替） */
  float trailPrints(vec2 XZ, vec2 P, vec2 v){
    float sp = length(v);
    vec2 dir = sp < 0.01 ? vec2(0.0, 1.0) : v / sp;
    float ang = atan(dir.x, dir.y);
    float fp = 0.0;
    for (int k = 0; k < 12; k++) {
      float f = float(k);
      vec2 c = P - dir * (f * 0.38);
      float side = mod(f, 2.0) < 1.0 ? 1.0 : -1.0;
      fp += footPrint(XZ, c, ang, side) * (1.0 - f / 12.0);
    }
    return clamp(fp, 0.0, 1.0);
  }


  /* 一只脚印：c=落脚点，ang=行进方向，side=左右脚 */

  void main(){
    float r = length(vWorld.xz);
    vec2 XZ = vWorld.xz;
    float rd0 = length(XZ - uPos0);
    float rd1 = length(XZ - uPos1);
    float nearP = 1.0 - smoothstep(0.0, 3.4, min(rd0, rd1));

    /* ---------------- 水 ---------------- */
    vec3 water = uTop * 0.34 + uHaze * 0.12;

    /* 两个人脚下荡开的同心涟漪 */
    float rip = 0.0;
    rip += pow(sin(rd0 * 10.0 - uTime * 1.8) * 0.5 + 0.5, 7.0) * exp(-rd0 * 0.62);
    rip += pow(sin(rd1 * 10.0 - uTime * 1.8) * 0.5 + 0.5, 7.0) * exp(-rd1 * 0.62);

    /* 水面上还有一层很慢的大涌 */
    float swell = fbm(XZ * 0.75 + vec2(uTime * 0.045, -uTime * 0.035));
    float wave = rip * 0.8 + swell * 0.20;

    water += uSnow * wave * 0.11;
    /* 水面反光：装置那一团、以及两个人脚下的亮点 */
    water += mix(uGlow, uSnow, 0.18) * exp(-r * 0.55) * (0.04 + 0.26 * uTemp);
    water += uSnow * (exp(-rd0 * 5.0) + exp(-rd1 * 5.0)) * 0.05;
    water *= 1.0 - smoothstep(3.8, 6.0, r) * 0.55;

    /* ---------------- 雪 ---------------- */
    vec3 snowc = uSnow * 0.150 + uHaze * 0.034;
    float n1 = fbm(XZ * 0.42 + vec2(uTime * 0.004, 0.0));
    float n2 = fbm(XZ * 1.15 - vec2(0.0, uTime * 0.008));
    float relief = n1 * 0.62 + n2 * 0.38;
    snowc *= 0.50 + 1.15 * relief;
    float ridge = abs(fract(relief * 5.0) - 0.5) * 2.0;
    snowc += uSnow * pow(1.0 - ridge, 6.0) * 0.032;
    snowc += mix(uGlow, uSnow, 0.30) * exp(-r * 0.85) * (0.04 + 0.16 * uTemp);
    float pulse = sin(r * 2.6 - uTime * 1.1) * 0.5 + 0.5;
    snowc += mix(uGlow, uSnow, 0.3) * pow(pulse, 8.0) * exp(-r * 0.5) * 0.10 * uDev;
    float sp = fbm(XZ * 3.4 + vec2(uTime * 0.02, -uTime * 0.015));
    snowc += uSnow * pow(max(0.0, sp - 0.56) * 2.6, 5.0) * 0.62;
    snowc *= 1.0 - smoothstep(4.4, 6.0, r) * 0.75;

    /* ---------------- 结冰：从两个人脚边往外冻 ---------------- */
    float freeze = smoothstep(0.0, 0.62, uTemp);
    float pn = fbm(XZ * 1.05 + 7.3);
    float m = smoothstep(pn - 0.26, pn + 0.26, freeze * (0.88 + 0.32 * nearP));

    vec3 col = mix(water, snowc, m);

    /* 结冰的前沿：一圈碎冰的亮边 */
    float front = 1.0 - abs(m * 2.0 - 1.0);
    col += uSnow * pow(front, 3.0) * 0.09 * (1.0 - uTemp * 0.55);

    /* ---------------- 脚印（只在雪上） ---------------- */
    if (m > 0.02) {
      float fp = trailPrints(XZ, uPos0, uVel0) + trailPrints(XZ, uPos1, uVel1);
      fp = clamp(fp, 0.0, 1.0) * m * smoothstep(0.35, 0.75, freeze);
      /* 压下去的地方暗一点，脚印边上一圈被挤出来的雪亮一点 */
      col = mix(col, col * 0.45 + uHaze * 0.05, fp);
    }

    /* 那条正在合拢的裂缝 */
    col *= 1.0 - pow(seamLine(vWorld, 0.34), 2.0) * 0.72 * smoothstep(0.0, 0.5, uSeam) * (1.0 - uTemp * 0.6);

    gl_FragColor = vec4(fogIt(col, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* 顶：一个倒扣下来的雪穹——霜纹、缓慢流动的雪云、正中的冷光 */
const CEIL_FRAG = SURF_COMMON + `
  void main(){
    float r = length(vWorld.xz);
    vec2 XZ = vWorld.xz;

    vec3 col = uTop * 0.55 + uHaze * 0.10;

    /* 缓慢流动的雪云 */
    float n1 = fbm(XZ * 0.55 + vec2(uTime * 0.010, uTime * 0.006));
    float n2 = fbm(XZ * 1.6 - vec2(uTime * 0.016, 0.0));
    float cloud = n1 * 0.65 + n2 * 0.35;
    col *= 0.55 + 0.95 * cloud;

    /* 细霜：像玻璃上结的冰花 */
    float frost = fbm(XZ * 6.5 + vec2(0.0, uTime * 0.02));
    col += uSnow * pow(max(0.0, frost - 0.62) * 2.4, 3.0) * 0.10;

    /* 正中一小片冷光，像开在天上的窗 */
    col += uSnow * exp(-r * 0.42) * 0.045;
    col += uHaze * exp(-r * 0.28) * 0.05;

    /* 装置亮起来时，天花上也有一个暖的中心 */
    col += uGlow * exp(-r * 0.55) * 0.11 * uDev;

    /* 雪线也一路爬到天花上 */
    col += uSnow * pow(seamLine(vWorld, 0.30), 2.5) * 0.022 * smoothstep(0.0, 0.55, uSeam) * (1.0 - uTemp * 0.7);

    col *= 1.0 - smoothstep(3.6, 6.0, r) * 0.55;

    gl_FragColor = vec4(fogIt(col, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function surfaceMat(frag, side) {
  return new THREE.ShaderMaterial({
    uniforms: U, vertexShader: SURF_VERT, fragmentShader: frag,
    side, depthWrite: true,
  });
}

/* --------------------------------------------------------- 3 环形展厅 */
const wall = new THREE.Mesh(
  new THREE.CylinderGeometry(ROOM.R, ROOM.R, ROOM.H, 96, 1, true),
  surfaceMat(WALL_FRAG, THREE.BackSide)
);
wall.position.y = ROOM.H / 2;
scene.add(wall);

const floor = new THREE.Mesh(new THREE.CircleGeometry(ROOM.R, 96), surfaceMat(FLOOR_FRAG, THREE.FrontSide));
floor.rotation.x = -Math.PI / 2;
floor.position.y = 0.001;
scene.add(floor);

const ceil = new THREE.Mesh(new THREE.CircleGeometry(ROOM.R, 96), surfaceMat(CEIL_FRAG, THREE.FrontSide));
ceil.rotation.x = Math.PI / 2;
ceil.position.y = ROOM.H - 0.001;
scene.add(ceil);

/* ------------------------------------- 4 气泵装置：由雪凝结而成，两人靠近才出现 */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,242,228,.5)');
  g.addColorStop(0.42, 'rgba(255,220,190,.10)');
  g.addColorStop(1.0, 'rgba(255,200,170,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const GLOW_TEX = glowTexture();

/* 装置的目标形状：一团点云。不渲染成实体，雪自己走过去拼出来 */
const DEV_N = 4600;
const devTarget = new Float32Array(DEV_N * 3);
{
  let d = 0;
  const put = (x, y, z) => {
    if (d >= DEV_N) return;
    devTarget[d * 3] = x; devTarget[d * 3 + 1] = y; devTarget[d * 3 + 2] = z; d++;
  };
  /* 底盘：一圈厚点的环 */
  for (let i = 0; i < 620; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.38 + Math.random() * 0.24;
    put(Math.cos(a) * r, 0.015 + Math.random() * 0.06, Math.sin(a) * r);
  }
  /* 底盘收成锥 */
  for (let i = 0; i < 340; i++) {
    const a = Math.random() * Math.PI * 2;
    const k = Math.random();
    const r = 0.44 * (1 - k) + 0.13 * k;
    put(Math.cos(a) * r, 0.05 + k * 0.32, Math.sin(a) * r);
  }
  /* 中轴 */
  for (let i = 0; i < 420; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.022 + Math.random() * 0.05;
    put(Math.cos(a) * r, 0.34 + Math.random() * 1.78, Math.sin(a) * r);
  }
  /* 五层雪花枝 */
  const LY = [0.95, 1.28, 1.61, 1.94, 2.18];
  const LR = [0.92, 0.80, 0.68, 0.55, 0.38];
  const per = Math.floor((DEV_N - 1380 - 260) / (5 * 6));
  for (let L = 0; L < 5; L++) {
    const y = LY[L], R = LR[L];
    for (let a2 = 0; a2 < 6; a2++) {
      const ang = (a2 / 6) * Math.PI * 2 + L * 0.26;
      for (let j = 0; j < per; j++) {
        const f = Math.random();
        const rr = 0.06 + f * R;
        const lift = f * f * (L === 4 ? 0.17 : 0.075);
        put(
          Math.cos(ang) * rr + (Math.random() - 0.5) * 0.055,
          y + lift + (Math.random() - 0.5) * 0.05,
          Math.sin(ang) * rr + (Math.random() - 0.5) * 0.055
        );
      }
    }
  }
  /* 顶上一撮 */
  while (d < DEV_N) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.28;
    put(Math.cos(a) * r, 2.06 + Math.random() * 0.32, Math.sin(a) * r);
  }
}

/* 装置的光：凝结完成才亮 */
const devLight = new THREE.PointLight(0xffb27a, 0, 9.0, 2.0);
devLight.position.set(0, 1.35, 0);
scene.add(devLight);

const devHalo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: GLOW_TEX, color: 0xffb887, transparent: true, opacity: 0,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
}));
devHalo.scale.set(2.6, 2.6, 1);
devHalo.position.set(0, 1.3, 0);
scene.add(devHalo);

const floorGlow = new THREE.Mesh(
  new THREE.CircleGeometry(2.2, 48),
  new THREE.MeshBasicMaterial({ map: GLOW_TEX, color: 0xffa878, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })
);
floorGlow.rotation.x = -Math.PI / 2;
floorGlow.position.y = 0.014;
scene.add(floorGlow);

/* 底盘的一圈呼吸光环 */
const devRing = new THREE.Mesh(
  new THREE.RingGeometry(0.52, 0.62, 64),
  new THREE.MeshBasicMaterial({ color: 0xffc79a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
);
devRing.rotation.x = -Math.PI / 2;
devRing.position.y = 0.02;
scene.add(devRing);

/* 每次喷气往外推的一圈空气环 */
const puffRing = new THREE.Mesh(
  new THREE.RingGeometry(0.46, 0.56, 96),
  new THREE.MeshBasicMaterial({ color: 0xffc79a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
);
puffRing.rotation.x = -Math.PI / 2;
puffRing.position.y = 0.018;
scene.add(puffRing);

/* 光 */
const key = new THREE.DirectionalLight(0xb9cffb, 1.05);
key.position.set(2.5, 6, 3);
scene.add(key);
const fillLight = new THREE.DirectionalLight(0x5f83c4, 0.32);
fillLight.position.set(-3, 2, -4);
scene.add(fillLight);
scene.add(new THREE.AmbientLight(0x1b2c4a, 0.55));


/* ------------------------------------------------- 天光与地面的雾 */
const CONE_FRAG = `
  precision highp float;
  varying float vH;
  varying vec3 vN, vW;
  uniform float uTemp;
  uniform vec3 uGlow, uSnow;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float facing = abs(dot(normalize(vN), V));
    float a = pow(1.0 - vH, 2.4) * pow(facing, 1.6);
    gl_FragColor = vec4(mix(uSnow, uGlow, uTemp * 0.8), a * 0.16);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const CONE_VERT = `
  varying float vH;
  varying vec3 vN, vW;
  void main(){
    vH = clamp((position.y + 2.0) / 4.0, 0.0, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const cone = new THREE.Mesh(
  new THREE.CylinderGeometry(0.9, 3.4, 4.0, 48, 1, true),
  new THREE.ShaderMaterial({
    uniforms: { uTemp: U.uTemp, uGlow: U.uGlow, uSnow: U.uSnow },
    vertexShader: CONE_VERT, fragmentShader: CONE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  })
);
cone.position.y = 2.0;
scene.add(cone);

const HAZE_FRAG = `
  precision highp float;
  varying float vH;
  uniform float uTemp;
  uniform vec3 uHaze, uGlow;
  void main(){
    float a = pow(vH, 2.0) * 0.075;
    gl_FragColor = vec4(mix(uHaze, uGlow, uTemp * 0.35), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const HAZE_VERT = `
  varying float vH;
  void main(){
    vH = 1.0 - clamp((position.y + 0.9) / 1.8, 0.0, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const hazeBand = new THREE.Mesh(
  new THREE.CylinderGeometry(ROOM.R - 0.05, ROOM.R - 0.05, 1.8, 72, 1, true),
  new THREE.ShaderMaterial({
    uniforms: { uTemp: U.uTemp, uHaze: U.uHaze, uGlow: U.uGlow },
    vertexShader: HAZE_VERT, fragmentShader: HAZE_FRAG,
    transparent: true, depthWrite: false, side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
  })
);
hazeBand.position.y = 0.9;
scene.add(hazeBand);

/* -------------------------------------------------------------- 5 雪 */
/* 两半边：一半跟着 A，一半跟着 B；中间的雪线会随距离合拢；
   其中 4600 颗会在最后一刻走过去凝成气泵装置 */
const SNOW_N = 13000;
const snowGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(SNOW_N * 3);
  const seed = new Float32Array(SNOW_N);
  const side = new Float32Array(SNOW_N);
  const isDev = new Float32Array(SNOW_N);
  const target = new Float32Array(SNOW_N * 3);

  /* 随机挑 SNOW_N 里的 DEV_N 颗去做装置，每颗分到一个独占的目标点 */
  const pool = [];
  for (let i = 0; i < SNOW_N; i++) pool.push(i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const devOf = new Set();
  for (let i = 0; i < DEV_N; i++) {
    const idx = pool[i];
    devOf.add(idx);
    isDev[idx] = 1;
    target[idx * 3] = devTarget[i * 3];
    target[idx * 3 + 1] = devTarget[i * 3 + 1];
    target[idx * 3 + 2] = devTarget[i * 3 + 2];
  }

  for (let i = 0; i < SNOW_N; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 7.0;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = Math.random() * 4.2;
    pos[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = Math.random();
    side[i] = Math.random() < 0.5 ? 0 : 1;
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  snowGeo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  snowGeo.setAttribute('aDev', new THREE.BufferAttribute(isDev, 1));
  snowGeo.setAttribute('aTarget', new THREE.BufferAttribute(target, 3));
}

const snowMat = new THREE.ShaderMaterial({
  uniforms: {
    uTime: U.uTime, uTemp: U.uTemp, uSnow: U.uSnow, uSnowB: U.uSnowB, uGlow: U.uGlow,
    uDPR: U.uDPR, uPxScale: U.uPxScale, uDev: U.uDev, uSeam: U.uSeam, uPuff: U.uPuff,
    uMid: U.uMid, uAxis: U.uAxis, uPos0: U.uPos0, uPos1: U.uPos1,
    uVel0: U.uVel0, uVel1: U.uVel1,
  },
  vertexShader: `
    attribute float aSeed, aSide, aDev;
    attribute vec3 aTarget;
    uniform float uTime, uTemp, uDPR, uPxScale, uDev, uSeam, uPuff;
    uniform vec2 uMid, uAxis, uPos0, uPos1, uVel0, uVel1;
    varying float vA, vS, vSide, vDev;

    void main(){
      vec3 p = position;
      float s = aSeed;

      /* 落下 + 循环 */
      p.y = mod(p.y - uTime * mix(0.30, 0.46, uTemp) + s * 1.9, 4.2) + 0.02;

      /* 归属：哪一边的雪就绕着哪一边的人转 */
      vec2 own = aSide < 0.5 ? uPos0 : uPos1;
      vec2 rel = p.xz - own;
      float r = max(0.001, length(rel));
      float spin = uTime * (0.16 + 0.12 * s) * (aSide < 0.5 ? 1.0 : -1.0) / (1.0 + r * 0.22);
      float ca = cos(spin), sa = sin(spin);
      rel = vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
      float pull = 1.0 - smoothstep(1.2, 5.8, r) * 0.58;
      p.xz = own + rel * pull;

      p.x += sin(uTime * 0.33 + s * 21.0) * 0.16;
      p.z += cos(uTime * 0.27 + s * 17.0) * 0.16;

      /* 身体把雪推开：每具身体一个排斥场，径向推开 + 往上卷 + 顺风带一点 */
      vec3 lift = vec3(0.0);
      for (int i = 0; i < 2; i++) {
        vec2 P = i == 0 ? uPos0 : uPos1;
        vec2 V = i == 0 ? uVel0 : uVel1;
        vec2 dd = p.xz - P;
        float dist = length(dd);
        if (dist < 0.62) {
          float k = 1.0 - smoothstep(0.06, 0.62, dist);
          k *= k;
          vec2 dir = normalize(dd + vec2(0.0001, 0.0001));
          p.xz += dir * k * 0.19;
          /* 身体高度范围内才卷，头顶以上不管 */
          float body = smoothstep(-0.05, 0.35, p.y) * (1.0 - smoothstep(1.45, 1.95, p.y));
          lift.y += k * body * 0.15;
          /* 走动时把雪往前带，像带起的一阵风 */
          float sp = min(length(V), 1.6);
          p.xz += normalize(V + vec2(0.0001, 0.0)) * k * sp * 0.06;
        }
      }
      p += lift;

      /* 雪线：两人中间那条缝，越近越合 */
      float seam = abs(dot(p.xz - uMid, uAxis));
      float gap = smoothstep(0.0, max(0.06, uSeam), seam);

      /* 凝结：一份雪从空中落到装置的位置上 */
      vec3 q = p;
      if (aDev > 0.5) {
        float stag = clamp((uDev - s * 0.18) / 0.55, 0.0, 1.0);
        stag = stag * stag * (3.0 - 2.0 * stag);
        q = mix(p, aTarget, stag);
        q.y += sin(uTime * 0.9 + s * 7.0) * 0.012 * stag;
        /* 气泵：每一次喷气，顶上的雪被顶起来、四散一点 */
        float kick = uPuff * smoothstep(0.15, 1.9, aTarget.y) * stag;
        q.y += kick * 0.26;
        q.xz += normalize(aTarget.xz + vec2(0.0001)) * kick * 0.07;
        gap = mix(gap, 1.0, stag);
      }

      vec4 mv = modelViewMatrix * vec4(q, 1.0);
      gl_Position = projectionMatrix * mv;

      float z = max(0.35, -mv.z);
      gl_PointSize = clamp((0.011 + 0.014 * s) * uPxScale / z, 1.0, 30.0 * uDPR);

      vA = gap * smoothstep(16.0, 2.0, -mv.z) * (0.45 + 0.55 * s);
      vS = s;
      vSide = aSide;
      vDev = aDev;
    }
  `,
  fragmentShader: `
    precision highp float;
    uniform vec3 uSnow, uSnowB, uGlow;
    uniform float uTemp;
    varying float vA, vS, vSide, vDev;
    void main(){
      float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
      if (a < 0.01) discard;

      vec3 c = vSide < 0.5 ? uSnow : uSnowB;
      c = mix(c, uGlow, uTemp * 0.55);
      if (vDev > 0.5) c = mix(c, mix(uSnow, uGlow, 0.30 + 0.55 * uTemp), 0.5);

      float birth = smoothstep(0.0, 0.30, uTemp);   /* 开场不下雪，人走近了才落 */
      gl_FragColor = vec4(c * (0.7 + 0.8 * vS), a * vA * 0.5 * birth);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const snow = new THREE.Points(snowGeo, snowMat);
snow.frustumCulled = false;
scene.add(snow);

/* L3 近景虚焦雪 */
const BOKEH_N = 46;
const bokehGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(BOKEH_N * 3);
  const seed = new Float32Array(BOKEH_N);
  for (let i = 0; i < BOKEH_N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 7;
    pos[i * 3 + 1] = (Math.random() - 0.2) * 5 + 1.6;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 7;
    seed[i] = Math.random();
  }
  bokehGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  bokehGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
}
const bokeh = new THREE.Points(bokehGeo, new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uTemp: U.uTemp, uSnow: U.uSnow, uDPR: U.uDPR, uCam: { value: new THREE.Vector2() } },
  vertexShader: `
    attribute float aSeed;
    uniform float uTime, uTemp, uDPR;
    uniform vec2 uCam;
    varying float vA;
    void main(){
      vec3 p = position;
      float s = aSeed;
      p.y = mod(p.y - uTime * mix(0.18, 0.28, uTemp) + s * 5.0, 5.0) - 0.3;
      p.x += sin(uTime * 0.4 + s * 13.0) * 0.4;
      p.z += cos(uTime * 0.31 + s * 9.0) * 0.4;
      vec2 rel = p.xz - uCam;
      rel = mod(rel + 3.5, 7.0) - 3.5;
      p.xz = uCam + rel;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float z = max(0.3, -mv.z);
      gl_PointSize = clamp((10.0 + 22.0 * s) * uDPR * (1.6 / z), 2.0 * uDPR, 34.0 * uDPR);
      vA = smoothstep(2.4, 0.6, z) * (0.35 + 0.65 * (1.0 - s));
    }
  `,
  fragmentShader: `
    precision highp float;
    uniform vec3 uSnow;
    varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d) * 0.1;
      if (a < 0.002) discard;
      gl_FragColor = vec4(uSnow, a * vA);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}));
bokeh.frustumCulled = false;
scene.add(bokeh);

/* ---------------------------------------- 5.5 装置往上冒的雾（气泵在排气） */
const MIST_N = 150;
(() => {
  const pos = new Float32Array(MIST_N * 3);
  const seed = new Float32Array(MIST_N);
  for (let i = 0; i < MIST_N; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = Math.pow(Math.random(), 0.8) * 0.24;
    pos[i * 3] = Math.cos(a) * rr;
    pos[i * 3 + 1] = Math.random() * 3.4;
    pos[i * 3 + 2] = Math.sin(a) * rr;
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uTemp: U.uTemp, uDPR: U.uDPR, uPxScale: U.uPxScale,
      uDev: U.uDev, uPuff: U.uPuff, uSnow: U.uSnow, uGlow: U.uGlow,
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uTemp, uDPR, uPxScale, uDev, uPuff;
      varying float vA, vS;
      void main(){
        float s = aSeed;
        /* 往上走：平时慢慢升，喷气那一下窜上去 */
        float speed = 0.16 + 0.85 * uPuff;
        float h = mod(position.y + uTime * speed * (0.7 + 0.6 * s) + s * 3.4, 3.6);
        /* 越高摊得越开，像散掉的雾 */
        float spread = 1.0 + h * 0.30 + uPuff * 0.25;
        vec3 p = vec3(position.x * spread, h, position.z * spread);
        p.x += sin(uTime * 0.8 + s * 31.0) * 0.10 * h;
        p.z += cos(uTime * 0.7 + s * 27.0) * 0.10 * h;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float z = max(0.4, -mv.z);
        gl_PointSize = clamp((0.012 + 0.022 * s) * (1.0 + uPuff * 0.5) * uPxScale / z, 1.5, 56.0 * uDPR);

        float fade = smoothstep(0.0, 0.45, h) * (1.0 - smoothstep(1.6, 3.6, h));
        vA = fade * uDev * (0.018 + 0.12 * uPuff) * (0.4 + 0.6 * s);
        vS = s;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uSnow, uGlow;
      uniform float uTemp;
      varying float vA, vS;
      void main(){
        float a = smoothstep(0.5, 0.02, length(gl_PointCoord - 0.5));
        if (a < 0.01) discard;
        vec3 c = mix(uSnow, uGlow, 0.35 + 0.45 * uTemp);
        gl_FragColor = vec4(c, a * vA);
      }
    `,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  scene.add(pts);
})();

/* ------------------------------------------------- 6 两位观众（雪做的） */
function makeFigure() {
  const N = 1300;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  let i = 0;
  const push = (x, y, z) => {
    if (i >= N) return;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    seed[i] = Math.random();
    i++;
  };
  while (i < N) {
    const r = Math.random();
    if (r < 0.11) {
      /* 头 */
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const rr = 0.112 * (0.78 + 0.22 * Math.random());
      push(Math.sin(ph) * Math.cos(th) * rr, 1.545 + Math.cos(ph) * rr * 1.1, Math.sin(ph) * Math.sin(th) * rr);
    } else if (r < 0.60) {
      /* 躯干：肩宽腰窄 */
      const a = Math.random() * Math.PI * 2;
      const rr = 0.70 + 0.30 * Math.random();
      const k = Math.random();
      const y = 0.76 + k * 0.72;
      const rx = 0.108 + 0.108 * k;
      const rz = 0.078 + 0.046 * k;
      push(Math.cos(a) * rx * rr, y, Math.sin(a) * rz * rr);
    } else if (r < 0.74) {
      /* 手臂 */
      const side = Math.random() < 0.5 ? -1 : 1;
      const y = 0.92 + Math.random() * 0.58;
      const w = 0.045 * Math.cbrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      push(side * (0.185 + 0.035 * ((y - 0.92) / 0.58)) + Math.cos(a) * w,
           y, Math.sin(a) * w * 0.7);
    } else {
      /* 腿 */
      const side = Math.random() < 0.5 ? -1 : 1;
      const a = Math.random() * Math.PI * 2;
      const rr = (0.68 + 0.32 * Math.random()) * 0.082;
      push(side * 0.105 + Math.cos(a) * rr, 0.02 + Math.random() * 0.76, Math.sin(a) * rr);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uTemp: U.uTemp, uSnow: U.uSnow, uGlow: U.uGlow, uDPR: U.uDPR, uPxScale: U.uPxScale, uOp: { value: 1 } },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uPxScale, uTemp;
      varying float vS;
      void main(){
        vec3 p = position;
        float s = aSeed;
        p.x += sin(uTime * 1.2 + s * 24.0) * 0.016;
        p.z += cos(uTime * 1.0 + s * 19.0) * 0.016;
        p.y += sin(uTime * 0.7 + s * 31.0) * 0.011;
        p.y += sin(uTime * 0.55) * 0.012;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float sizeM = (0.0074 + 0.0060 * s) * mix(0.52, 1.55, uTemp);
        gl_PointSize = max(1.0, sizeM * uPxScale / max(0.4, -mv.z));
        vS = s;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uSnow, uGlow;
      uniform float uTemp, uOp;
      varying float vS;
      void main(){
        float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
        if (a < 0.01) discard;
        vec3 c = mix(uSnow, uGlow, uTemp * 0.6);
        gl_FragColor = vec4(c * (0.70 + 0.55 * vS), a * uOp * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;

  const foot = new THREE.Mesh(
    new THREE.CircleGeometry(0.6, 32),
    new THREE.MeshBasicMaterial({ map: GLOW_TEX, color: 0x9fc4ff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  foot.rotation.x = -Math.PI / 2;
  foot.position.y = 0.016;

  /* 身边绕着的雪 */
  const AURA = 130;
  const ap = new Float32Array(AURA * 3);
  const as = new Float32Array(AURA);
  for (let k = 0; k < AURA; k++) {
    const th = Math.random() * Math.PI * 2;
    const r = 0.30 + Math.random() * 0.38;
    ap[k * 3] = Math.cos(th) * r;
    ap[k * 3 + 1] = 0.1 + Math.random() * 1.7;
    ap[k * 3 + 2] = Math.sin(th) * r;
    as[k] = Math.random();
  }
  const ag = new THREE.BufferGeometry();
  ag.setAttribute('position', new THREE.BufferAttribute(ap, 3));
  ag.setAttribute('aSeed', new THREE.BufferAttribute(as, 1));
  const aura = new THREE.Points(ag, new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uTemp: U.uTemp, uSnow: U.uSnow, uPxScale: U.uPxScale },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uPxScale, uTemp;
      varying float vA;
      void main(){
        vec3 p = position;
        float s = aSeed;
        float a = uTime * (0.45 + s * 0.7) + s * 6.283;
        vec3 q = vec3(cos(a) * length(p.xz), p.y, sin(a) * length(p.xz));
        q.y = mod(q.y - uTime * mix(0.09, 0.17, uTemp) + s * 2.0, 1.9);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
        gl_PointSize = max(1.0, (0.004 + 0.003 * s) * mix(0.85, 1.30, uTemp) * uPxScale / 4.0);
        vA = 1.0 - q.y / 1.9;
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vA;
      uniform vec3 uSnow, uGlow;
      uniform float uTemp;
      void main(){
        float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        if (a < 0.01) discard;
        gl_FragColor = vec4(mix(uSnow, uGlow, uTemp * 0.5), a * vA * 0.10);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  aura.frustumCulled = false;

  const group = new THREE.Group();
  group.add(points, foot, aura);
  scene.add(group);

  return { group, mat, foot, aura, target: new THREE.Vector3(), pos: new THREE.Vector3(), has: false };
}

const FIG = [makeFigure(), makeFigure()];
FIG[0].group.position.set(-2.0, 0, 1.5);
FIG[1].group.position.set(2.4, 0, 1.1);
FIG[0].pos.copy(FIG[0].group.position);
FIG[1].pos.copy(FIG[1].group.position);

/* 两人之间升起的光 */
const betweenMat = new THREE.SpriteMaterial({
  map: GLOW_TEX, color: 0xffbe92, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
});
const between = new THREE.Sprite(betweenMat);
between.scale.set(1.2, 1.2, 1);
scene.add(between);

/* ------------------------------------------------------------ 7 输入 */
const pointers = new Map();
const active = [null, null];
const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();

function screenToFloor(cx, cy, out) {
  ndc.x = (cx / innerWidth) * 2 - 1;
  ndc.y = -(cy / innerHeight) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  if (!ray.ray.intersectPlane(plane, out)) return null;
  const r = Math.hypot(out.x, out.z);
  const maxR = 5.2;
  if (r > maxR) { out.x *= maxR / r; out.z *= maxR / r; }
  const minR = 1.7;
  if (r < minR) { out.x *= minR / Math.max(r, 0.01); out.z *= minR / Math.max(r, 0.01); }
  out.y = 0;
  return out;
}

function claimSlot(id) {
  for (let s = 0; s < 2; s++) if (active[s] === null) return s;
  return -1;
}

function onDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  enter();
  const slot = claimSlot(e.pointerId);
  if (slot < 0) return;
  active[slot] = e.pointerId;
  pointers.set(e.pointerId, { slot });
  const p = screenToFloor(e.clientX, e.clientY, new THREE.Vector3());
  if (p) { FIG[slot].target.copy(p); FIG[slot].has = true; }
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
}

function onMove(e) {
  const rec = pointers.get(e.pointerId);
  if (!rec) return;
  const p = screenToFloor(e.clientX, e.clientY, new THREE.Vector3());
  if (p) { FIG[rec.slot].target.copy(p); FIG[rec.slot].has = true; }
}

function onUp(e) {
  const rec = pointers.get(e.pointerId);
  if (!rec) return;
  active[rec.slot] = null;
  FIG[rec.slot].has = false;
  pointers.delete(e.pointerId);
}

addEventListener('pointerdown', onDown, { passive: true });
addEventListener('pointermove', onMove, { passive: true });
addEventListener('pointerup', onUp, { passive: true });
addEventListener('pointercancel', onUp, { passive: true });
addEventListener('contextmenu', (e) => e.preventDefault());

let lastMode = -1;
let spin = 0;
const DBG = { puff: null };
let modeStart = 0;

function updateFigures(dt, time) {
  if (LOCK_T !== null) {
    const d = 3.2 - LOCK_T * 2.0;
    FIG[0].group.position.set(-d / 2, 0, 1.95);
    FIG[1].group.position.set(d / 2, 0, 1.95);
    U.uVel0.value.set(0.30, 0.95);
    U.uVel1.value.set(-0.30, 0.95);
    VEL[0].set(0.30, 0.95);
    VEL[1].set(-0.30, 0.95);
    return d;
  }

  const nPtr = active.filter((v) => v !== null).length;
  if (nPtr !== lastMode) { lastMode = nPtr; modeStart = time; }

  if (nPtr === 2) {
    for (let s = 0; s < 2; s++) {
      const f = FIG[s];
      f.pos.lerp(f.target, 1 - Math.exp(-7 * dt));
      f.group.position.copy(f.pos);
    }
  } else if (nPtr === 1) {
    const s = active[0] !== null ? 0 : 1;
    const real = FIG[s], ghost = FIG[1 - s];
    real.pos.lerp(real.target, 1 - Math.exp(-7 * dt));
    real.group.position.copy(real.pos);

    const dir = new THREE.Vector3(real.pos.x, 0, real.pos.z);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const want = 3.6 - Math.min(3.0, Math.max(0, time - modeStart) * 0.12);
    const gT = new THREE.Vector3(real.pos.x + dir.x * want, 0, real.pos.z + dir.z * want);
    const r = Math.hypot(gT.x, gT.z);
    if (r > 5.0) { gT.x *= 5.0 / r; gT.z *= 5.0 / r; }
    const r2 = Math.hypot(gT.x, gT.z);
    if (r2 < 1.7) { gT.x *= 1.7 / r2; gT.z *= 1.7 / r2; }
    ghost.pos.lerp(gT, 1 - Math.exp(-0.55 * dt));
    ghost.group.position.copy(ghost.pos);
  } else {
    /* 自动演示：两个人从左右两侧走进来 → 慢慢靠近 → 停一会儿 → 再分开 */
    const TLOOP = 48;                       // 一轮 48 秒
    const p = (time % TLOOP) / TLOOP;
    let u;                                  // 0 = 站在两侧，1 = 相会
    if (p < 0.46) { const q = p / 0.46; u = 1 - Math.pow(1 - q, 2.2); }   // 先走进来，再放慢
    else if (p < 0.74) u = 1;
    else u = 1 - smooth((p - 0.74) / 0.26);

    const half = lerp(3.4, 0.68, u);        // 半间距：6.8 米 → 1.36 米（一开始在画外）
    const zz = lerp(1.00, 1.95, u);         // 从偏后一点走到装置跟前
    const sway = Math.sin(time * 0.42) * 0.12 * u * u;
    /* 随相机一起转：画面转的时候，他们始终在画面前方，构图不散 */
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const rot = (lx, lz) => new THREE.Vector3(lx * cs + lz * sn, 0, -lx * sn + lz * cs);
    const A = rot(-half, zz + sway);
    const B = rot(half, zz - sway);
    FIG[0].pos.lerp(A, 1 - Math.exp(-1.5 * dt));
    FIG[1].pos.lerp(B, 1 - Math.exp(-1.5 * dt));
    FIG[0].group.position.copy(FIG[0].pos);
    FIG[1].group.position.copy(FIG[1].pos);
  }

  for (let s = 0; s < 2; s++) {
    const f = FIG[s];
    const sp = f.has ? 1 : 0.6;
    f.mat.uniforms.uOp.value = lerp(f.mat.uniforms.uOp.value, sp, 1 - Math.exp(-3 * dt));
    f.group.rotation.y = Math.atan2(-f.group.position.x, -f.group.position.z) * 0.22;
  }

  return FIG[0].group.position.distanceTo(FIG[1].group.position);
}

/* -------------------------------------------------------------- 声音 */
class Sound {
  constructor() { this.ready = false; this.on = false; }
  start() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    const drone = ctx.createGain();
    drone.gain.value = 0.10;
    drone.connect(this.master);
    [41.2, 61.7, 82.4].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = [1.0, 0.32, 0.16][i];
      o.connect(g).connect(drone); o.start();
    });

    const len = Math.floor(ctx.sampleRate * 3);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 620;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.05;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();

    this.warm = ctx.createGain();
    this.warm.gain.value = 0;
    this.warm.connect(this.master);
    [174.6, 261.6, 349.2, 523.3].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f * (1 + i * 0.0009);
      const g = ctx.createGain(); g.gain.value = 0.085 / (i * 0.8 + 1);
      o.connect(g).connect(this.warm); o.start();
    });
    this.ready = true;
  }
  enable(on) {
    this.start();
    if (!this.ready) return;
    this.on = on;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.5);
  }
  update(temp) {
    if (!this.ready || !this.on) return;
    const n = this.ctx.currentTime;
    this.warm.gain.setTargetAtTime(temp * 0.22, n, 0.6);
    this.windFilter.frequency.setTargetAtTime(520 + temp * 1000, n, 0.6);
    this.windGain.gain.setTargetAtTime(0.05 - temp * 0.018, n, 0.6);
  }
}
const sound = new Sound();

/* ------------------------------------------------------------- HUD */
const el = {
  entry: document.getElementById('entry'),
  go: document.getElementById('go'),
  fill: document.getElementById('fill'),
  st: document.getElementById('st'),
  dist: document.getElementById('dist'),
  tt: document.getElementById('tt'),
  readout: document.getElementById('readout'),
  hint: document.getElementById('hint'),
  sound: document.getElementById('sound'),
};
if (CLEAN) { document.getElementById('hud').style.display = 'none'; el.entry.style.display = 'none'; document.body.classList.add('entered'); }

let entered = false;
function enter() {
  if (entered) return;
  entered = true;
  el.entry.classList.add('gone');
  document.body.classList.add('entered');
  sound.enable(true);
  el.sound.classList.remove('muted');
}
if (el.go) el.go.addEventListener('click', (e) => { e.preventDefault(); startWarp(); });
el.sound.addEventListener('click', (e) => {
  e.preventDefault(); e.stopPropagation();
  const on = sound.on !== true;
  sound.enable(on);
  el.sound.classList.toggle('muted', !on);
});
el.sound.classList.add('muted');

if (LOCK_T !== null || CLEAN) {
  el.entry.classList.add('gone');
  document.body.classList.add('entered');
  entered = true;
}

let lastUI = 0;
function updateHUD(temp, dist, nPtr) {
  el.fill.style.width = (temp * 100).toFixed(1) + '%';
  el.fill.style.background = `rgb(${Math.round(lerp(200, 255, temp))},${Math.round(lerp(226, 140, temp))},${Math.round(lerp(255, 90, temp))})`;
  let state = '等待第二位';
  if (temp > 0.78) state = '相变 · PHASE CHANGE';
  else if (temp > 0.18) state = '色温偏移';
  else if (nPtr >= 1) state = '接近中';
  else state = '自动演示';
  el.st.textContent = state;
  el.dist.textContent = 'D ' + dist.toFixed(2) + ' m';
  el.tt.textContent = 'T ' + temp.toFixed(2);
  el.readout.classList.toggle('live', temp > 0.2);
  el.hint.classList.toggle('show', entered && nPtr < 2 && temp < 0.18);
}

/* ==========================================================================
   封面：一颗雪球
   —— 玻璃球里有雪地、松树和一间亮着灯的小屋，点一下走进去
   ========================================================================== */
const coverMats = [];
const coverScene = new THREE.Scene();
const coverCam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 60);
coverCam.position.set(0, 1.90, 5.98);
coverCam.lookAt(0, 1.66, 0);

/* 背景：一团深蓝的晕 */
{
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g2 = cv.getContext('2d');
  const grd = g2.createRadialGradient(256, 210, 30, 256, 256, 380);
  grd.addColorStop(0.0, '#1b2c50');
  grd.addColorStop(0.45, '#0e1a33');
  grd.addColorStop(1.0, '#05080f');
  g2.fillStyle = grd;
  g2.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  coverScene.background = tex;
}

const GLOBE_C = new THREE.Vector3(0, 1.95, 0);
const GLOBE_R = 1.2;
const GROUND_Y = 1.30;

/* 底座 */
{
  const lac = new THREE.MeshStandardMaterial({ color: 0x10160f, roughness: 0.55, metalness: 0.25 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.00, 1.08, 0.42, 64), lac);
  base.position.y = 0.57;
  coverScene.add(base);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.015, 0.030, 16, 64),
    new THREE.MeshStandardMaterial({ color: 0xb99a63, roughness: 0.35, metalness: 0.8 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.775;
  coverScene.add(rim);


}

/* 球里的天：一层从上到下由蓝转暖的渐变 */
{
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_R * 0.985, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        precision highp float;
        varying vec3 vP;
        void main(){
          float h = clamp(vP.y / ${GLOBE_R.toFixed(3)} * 0.5 + 0.5, 0.0, 1.0);
          vec3 low  = vec3(0.26, 0.30, 0.38);
          vec3 midc = vec3(0.13, 0.22, 0.42);
          vec3 high = vec3(0.05, 0.10, 0.26);
          vec3 c = mix(low, midc, smoothstep(0.42, 0.62, h));
          c = mix(c, high, smoothstep(0.60, 0.96, h));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  sky.position.copy(GLOBE_C);
  coverScene.add(sky);
}

/* 球里的地：一块积雪的坡地 */
{
  const geo = new THREE.CircleGeometry(0.97, 96, 0, Math.PI * 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vP;
      void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vP;
      uniform float uTime;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.02; a *= 0.5; }
        return v;
      }
      void main(){
        vec2 p = vP * 2.4;
        float n = fbm(p * 1.6);
        float mound = smoothstep(0.25, 0.8, n);
        float r = length(vP);
        /* 雪：白里带一点点蓝，坡的背光处压深 */
        vec3 snow = mix(vec3(0.62, 0.72, 0.92), vec3(1.0, 1.0, 1.02), mound);
        /* 零星露出来的深色石头 */
        float rock = smoothstep(0.63, 0.70, fbm(p * 3.1 + 7.0)) * (1.0 - mound);
        snow = mix(snow, vec3(0.16, 0.22, 0.36), rock * 0.85);
        /* 边缘稍微暗一点，显得是个坡 */
        snow *= 0.82 + 0.35 * (1.0 - r);
        gl_FragColor = vec4(snow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const ground = new THREE.Mesh(geo, mat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  coverScene.add(ground);

  /* 球底那一汪雪：贴着玻璃内壁，从雪地高度一直填到球底 */
  const capT = Math.acos((GROUND_Y - GLOBE_C.y) / 1.19);
  const mound = new THREE.Mesh(
    new THREE.SphereGeometry(1.19, 64, 24, 0, Math.PI * 2, capT, Math.PI - capT),
    new THREE.MeshStandardMaterial({ color: 0xe8f1ff, roughness: 0.95 })
  );
  mound.position.copy(GLOBE_C);
  coverScene.add(mound);
  coverMats.push(mat);
}

/* 松树：一根杆 + 几层锥 */
const treeMat = new THREE.MeshStandardMaterial({
  color: 0xdcebff, roughness: 0.7, metalness: 0.0, emissive: 0x1b2b4a, emissiveIntensity: 0.5,
});
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x445773, roughness: 0.9 });
function makeTree(h) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.011, h * 0.26, 6), trunkMat);
  trunk.position.y = h * 0.13;
  g.add(trunk);
  const layers = 5;
  for (let i = 0; i < layers; i++) {
    const k = i / (layers - 1);
    const rr = h * (0.26 - 0.20 * k);
    const hh = h * (0.34 - 0.06 * k);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(rr, hh, 8, 1), treeMat);
    cone.position.y = h * (0.24 + k * 0.20);
    cone.rotation.y = i * 1.1;
    g.add(cone);
  }
  return g;
}
const TREES = [
  [-0.62, 1.02, 0.52, 0.9], [-0.30, 0.72, -0.28, 0.8],
  [0.55, 0.96, 0.34, 0.75], [0.16, 0.78, -0.55, 0.62],
  [0.74, 0.70, -0.18, 0.5], [-0.06, 0.66, 0.30, 0.42],
];
for (const [x, r, z, h] of TREES) {
  const t = makeTree(h);
  const len = Math.hypot(x, r) || 1;
  t.position.set((x / len) * Math.min(len, r), GROUND_Y, (z / len) * Math.min(len, r));
  t.rotation.y = Math.random() * 6.28;
  t.scale.setScalar(1 + Math.random() * 0.15);
  coverScene.add(t);
}

/* 小屋：一点暖光 */
{
  const house = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.18, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x6d5a48, roughness: 0.85 })
  );
  body.position.y = 0.09;
  house.add(body);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(0.27, 0.16, 4, 1),
    new THREE.MeshStandardMaterial({ color: 0xdfe9f8, roughness: 0.8 })
  );
  roof.position.y = 0.25;
  roof.rotation.y = Math.PI / 4;
  house.add(roof);

  const winMat = new THREE.MeshBasicMaterial({ color: 0xffcb8a });
  for (const dx of [-0.07, 0.07]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.055), winMat);
    w.position.set(dx, 0.10, 0.112);
    house.add(w);
  }
  const warm = new THREE.PointLight(0xffb877, 1.6, 1.5, 2.0);
  warm.position.set(0, 0.12, 0.12);
  house.add(warm);

  house.position.set(0.30, GROUND_Y, 0.30);
  house.rotation.y = -0.5;
  house.scale.setScalar(0.92);
  coverScene.add(house);
}

/* 球里的雪 */
const coverSnow = (() => {
  const N = 700;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * 1.0;
    pos[i * 3] = Math.cos(a) * rr;
    pos[i * 3 + 1] = GROUND_Y + Math.random() * 1.15;
    pos[i * 3 + 2] = Math.sin(a) * rr;
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPx: { value: 900 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uPx;
      varying float vA;
      void main(){
        float s = aSeed;
        vec3 p = position;
        /* 一直往下落，落到地面就回到顶上 */
        p.y = ${GROUND_Y.toFixed(2)} + mod(p.y - ${GROUND_Y.toFixed(2)} - uTime * (0.16 + 0.12 * s) + 1.15, 1.15);
        p.x += sin(uTime * 0.55 + s * 40.0) * 0.05;
        p.z += cos(uTime * 0.48 + s * 37.0) * 0.05;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.006 + 0.010 * s) * uPx / max(0.5, -mv.z), 1.0, 26.0);
        vA = 0.35 + 0.65 * s;
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vA;
      void main(){
        float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
        if (a < 0.02) discard;
        gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a * vA * 0.85);
      }
    `,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  coverScene.add(pts);
  coverMats.push(m);
  return pts;
})();

/* 玻璃球：一圈菲涅尔边 + 两块高光 */
const glassGroup = new THREE.Group();
{
  const glassMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    vertexShader: `
      varying vec3 vN, vV;
      void main(){
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vN, vV;
      void main(){
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.2);
        vec3 c = mix(vec3(0.30, 0.52, 0.86), vec3(1.0), f);
        gl_FragColor = vec4(c, f * 0.55 + 0.03);
      }
    `,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(GLOBE_R, 64, 48), glassMat);
  shell.position.copy(GLOBE_C);
  glassGroup.add(shell);

  /* 两块柔光：像参考图里玻璃上的高光 */
  const hiTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g2 = cv.getContext('2d');
    const grd = g2.createRadialGradient(64, 64, 2, 64, 64, 62);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g2.fillStyle = grd;
    g2.beginPath();
    g2.ellipse(64, 64, 62, 44, -0.5, 0, 6.283);
    g2.fill();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  for (const [sx, sy, sc] of [[-0.52, 0.62, 0.52], [0.66, -0.62, 0.16]]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: hiTex, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sp.position.set(GLOBE_C.x + sx, GLOBE_C.y + sy, sx > 0 ? 0.30 : 0.55);
    sp.scale.set(sc, sc * 0.8, 1);
    glassGroup.add(sp);
  }
  coverScene.add(glassGroup);
}

coverScene.add(new THREE.HemisphereLight(0x9dc0ff, 0x0b1220, 1.1));
{
  const d1 = new THREE.DirectionalLight(0xbcd4ff, 1.5);
  d1.position.set(-2.4, 4.2, 2.6);
  coverScene.add(d1);
  const d2 = new THREE.DirectionalLight(0x6d90d8, 0.9);
  d2.position.set(2.8, 1.6, -2.2);
  coverScene.add(d2);
}

/* 进入：镜头钻进雪球 */
let coverT = 0;
let warping = false;
function startWarp() {
  if (warping || entered) return;
  warping = true;
  entered = true;
  sound.enable(true);
  el.sound.classList.remove('muted');
  el.entry.classList.add('gone');
  document.body.classList.add('entered');
}

/* ---- 封面 → 展厅 的切换 ---- */
let mode = (CLEAN || LOCK_T !== null) ? 'scene' : 'cover';
let coverTime = 0;
let warpT = 0;

const veil = document.createElement('div');
veil.id = 'veil';
document.body.appendChild(veil);

function updateCover(dt, t) {
  coverSnow.material.uniforms.uTime.value = t;

  if (warping) {
    warpT += dt;
    const k = Math.min(1, warpT / 1.55);
    const e = k * k * (3 - 2 * k);
    coverCam.position.z = 5.98 - e * 5.0;
    coverCam.position.y = 1.92 + e * 0.02;
    coverCam.fov = 32 + e * 26;
    coverCam.updateProjectionMatrix();
    coverCam.lookAt(GLOBE_C.x, GLOBE_C.y - 0.03, 0);
    if (k > 0.72) veil.classList.add('on');
    if (k >= 1) { mode = 'scene'; setTimeout(() => veil.classList.remove('on'), 60); }
  } else {
    /* 没人碰的时候：极慢地左右看，球自己也在轻轻转 */
    const sway = Math.sin(t * 0.32) * 0.34;
    const bob = Math.sin(t * 0.62) * 0.015;
    coverCam.position.set(sway, 1.90 + bob, 5.98);
    coverCam.lookAt(GLOBE_C.x + sway * 0.12, 1.66, 0);
    glassGroup.rotation.y = Math.sin(t * 0.21) * 0.12;
  }

  coverSnow.material.uniforms.uPx.value =
    (innerHeight * DPR) / (2 * Math.tan((coverCam.fov * Math.PI) / 360));
}

/* 点雪球进馆：整屏都算 */
addEventListener('pointerdown', (e) => {
  if (mode !== 'cover' || warping) return;
  if (e.target.closest('#sound')) return;
  startWarp();
}, true);

/* ------------------------------------------------------------ 主循环 */
const clock = new THREE.Clock();
let time = 0;
let temp = 0;
const SNOW_B_TINT = new THREE.Color(0xa9b0ff);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  coverCam.aspect = camera.aspect;
  coverCam.updateProjectionMatrix();
  PX_SCALE = (innerHeight * DPR) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  U.uPxScale.value = PX_SCALE;
}
addEventListener('resize', resize);

/* 脚印：记每个人的朝向和速度，着色器沿着这个方向铺一串 */
const VEL = [new THREE.Vector2(0, -1), new THREE.Vector2(0, -1)];
const PV = [{ x: 0, z: 0, on: false }, { x: 0, z: 0, on: false }];
function updateVel(i, x, z, dt) {
  const p = PV[i];
  if (!p.on) { p.x = x; p.z = z; p.on = true; return; }
  const vx = (x - p.x) / Math.max(dt, 1e-3);
  const vz = (z - p.z) / Math.max(dt, 1e-3);
  if (Math.hypot(vx, vz) > 0.08) {
    VEL[i].x += (vx - VEL[i].x) * 0.15;
    VEL[i].y += (vz - VEL[i].y) * 0.15;
  }
  p.x = x; p.z = z;
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);

  /* 封面：只看雪球 */
  if (mode === 'cover') {
    coverTime += dt;
    updateCover(dt, coverTime);
    renderer.render(coverScene, coverCam);
    return;
  }

  time += dt;
  U.uTime.value = time;

  const d = updateFigures(dt, time);
  let target;
  if (LOCK_T !== null) target = LOCK_T;
  else target = smooth(clamp((3.2 - d) / 2.4, 0, 1));
  temp += (target - temp) * (1 - Math.exp(-3.2 * dt));

  paletteAt(temp);
  U.uTop.value.copy(cur.top);
  U.uHaze.value.copy(cur.haze);
  U.uFloor.value.copy(cur.floor);
  U.uGlow.value.copy(cur.glow);
  U.uSnow.value.copy(cur.snow);
  U.uTemp.value = temp;

  U.uFocus.value.set(
    (FIG[0].group.position.x + FIG[1].group.position.x) * 0.5,
    (FIG[0].group.position.z + FIG[1].group.position.z) * 0.5
  );

  /* 相机：呼吸 + 靠得越近越推近 + 两人靠近后整个画面绕着中心慢慢转 */
  const push = clamp((3.4 - d) / 3.4, 0, 1) * 0.45;
  spin += (0.012 + 0.22 * temp * temp) * dt;
  const R = CAM_Z - push;
  camera.position.set(
    Math.sin(spin) * R + Math.sin(time * 0.21) * 0.05,
    1.58 + Math.sin(time * 0.9) * 0.007 + Math.sin(time * 0.37) * 0.003,
    Math.cos(spin) * R
  );
  camera.lookAt(0, lerp(1.35, 1.55, temp), 0);
  camera.fov = lerp(45, 42, temp);
  camera.updateProjectionMatrix();
  PX_SCALE = (innerHeight * DPR) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  U.uPxScale.value = PX_SCALE;

  /* 装置：两人靠近到 1.5m 内，雪才开始凝成气泵 */
  const dev = smooth(clamp((temp - 0.55) / 0.30, 0, 1));
  U.uDev.value = dev;

  /* 气泵的呼吸：每 4.6 秒喷一次，喷的时候顶上被顶起来、雾窜上去 */
  const PUF = 4.6;
  const ph = (time / PUF) % 1;
  const puff = DBG.puff !== null ? DBG.puff : Math.exp(-Math.pow((ph - 0.08) / 0.085, 2.0));
  U.uPuff.value = puff;
  U.uPuffPh.value = ph;
  devLight.color.copy(cur.glow).lerp(cur.snow, 0.35);
  devLight.intensity = dev * (2.6 * (0.72 + 0.28 * Math.sin(time * 1.6)) + puff * 1.5);
  devHalo.material.color.copy(cur.glow);
  devHalo.material.opacity = dev * 0.32;
  devHalo.scale.setScalar(lerp(1.8, 3.6, dev) * (1 + 0.04 * Math.sin(time * 1.2)));
  floorGlow.material.color.copy(cur.glow);
  floorGlow.material.opacity = dev * 0.20;
  devRing.material.color.copy(cur.glow);
  devRing.material.opacity = dev * (0.14 + 0.10 * Math.sin(time * 2.2));
  devRing.scale.setScalar(1 + Math.sin(time * 1.1) * 0.03 + puff * 0.10);

  /* 每次喷气，地上有一圈往外推的空气环 */
  if (puffRing) {
    const q2 = Math.pow(ph, 0.65);
    puffRing.scale.setScalar(0.5 + q2 * 5.2);
    puffRing.material.opacity = dev * Math.pow(1.0 - ph, 2.2) * 0.18;
    puffRing.material.color.copy(cur.glow);
  }

  /* 雪线：两人之间的那条中线，越近越合 */
  const PA = FIG[0].group.position, PB = FIG[1].group.position;
  const ax = PB.x - PA.x, az = PB.z - PA.z;
  const al = Math.hypot(ax, az) || 1;
  U.uMid.value.set((PA.x + PB.x) * 0.5, (PA.z + PB.z) * 0.5);
  U.uAxis.value.set(ax / al, az / al);
  U.uPos0.value.set(PA.x, PA.z);
  U.uPos1.value.set(PB.x, PB.z);

  if (LOCK_T === null) {
    updateVel(0, PA.x, PA.z, dt);
    updateVel(1, PB.x, PB.z, dt);
    U.uVel0.value.copy(VEL[0]);
    U.uVel1.value.copy(VEL[1]);
  }
  U.uSeam.value = 1.05 * (1 - smooth(clamp((3.2 - d) / 2.4, 0, 1)));
  U.uSnowB.value.copy(cur.snow).lerp(SNOW_B_TINT, 0.7);

  /* 两人之间 */
  between.position.set(
    (FIG[0].group.position.x + FIG[1].group.position.x) * 0.5, 1.05,
    (FIG[0].group.position.z + FIG[1].group.position.z) * 0.5
  );
  betweenMat.opacity = Math.max(0, temp - 0.45) * 0.45;
  between.scale.setScalar(lerp(0.9, 1.7, temp) * (0.94 + 0.06 * Math.sin(time * 1.4)));

  /* 雪跟随镜头 */
  bokeh.material.uniforms.uCam.value.set(camera.position.x, camera.position.z);

  sound.update(temp);

  if (time - lastUI > 0.08) {
    lastUI = time;
    updateHUD(temp, d, active.filter((v) => v !== null).length);
  }

  renderer.render(scene, camera);
}

renderer.setAnimationLoop(tick);

window.__snowline = { scene, camera, renderer, pin: (v) => { LOCK_T = v; }, FIG, U, dbg: DBG };
