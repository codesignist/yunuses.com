"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import useLabKeys from "lib/useLabKeys";
import LabOptionBar from "components/molecules/LabOptionBar";
import { hasWebGL2, markWebGL2Unavailable, useWebGL2 } from "lib/webgl";

const CUBE_HALF = 320;
const CAM_DIST = 1400;
// Odak, sekil kisa kenarin yaklasik %80'ini kaplayacak sekilde pencereden
// turetiliyor. Onceden 1000 pikselde sabitti: buyuk ekranda ortada kucuk
// kaliyor, telefonda iki yandan tasiyordu.
const FOCAL_PER_PX = 1.62;
const POINTS = 200000;
const WARMUP = 1000;
// Toplamali karisimda cizgi basina isik, kisa kenari 800 aygit pikseli olan
// ekrana gore. WebGL cizgisi her zaman bir aygit pikseli: sekil buyudukce
// cizgiler seyrekleyip soluyor, isik ayni oranda artiriliyor.
const LINE_GAIN = 0.2;
// Yorungenin ustunde akan isiklar: denklemin zamanla nasil ilerledigi durgun
// bir cizgide gorunmuyordu.
const COMETS = 18;
const COMET_GAP = POINTS / COMETS;
const REVEAL_SECONDS = 2.6;
const NEAR_D = CAM_DIST - CUBE_HALF * 2;
const FAR_D = CAM_DIST + CUBE_HALF * 2;

const ATTRACTORS = {
  lorenz: {
    label: "Lorenz",
    // Yavas gectigi yerin rengi, hizli gectigi yerin rengi.
    slow: 0x2a5bff,
    fast: 0x7fe9ff,
    gain: 0.55,
    dt: 0.005,
    flow: 260,
    start: [0.1, 0, 0],
    f: (x, y, z) => [10 * (y - x), x * (28 - z) - y, x * y - (8 / 3) * z],
  },
  aizawa: {
    label: "Aizawa",
    slow: 0x8a3dff,
    fast: 0xff86c8,
    gain: 0.8,
    dt: 0.01,
    flow: 190,
    start: [0.1, 0, 0],
    f: (x, y, z) => {
      const a = 0.95;
      const b = 0.7;
      const c = 0.6;
      const d = 3.5;
      const e = 0.25;
      const f = 0.1;
      return [
        (z - b) * x - d * y,
        d * x + (z - b) * y,
        c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x,
      ];
    },
  },
  halvorsen: {
    label: "Halvorsen",
    slow: 0xff3d1f,
    fast: 0xffc861,
    gain: 0.85,
    dt: 0.005,
    flow: 260,
    start: [-1.48, -1.51, 2.04],
    f: (x, y, z) => {
      const a = 1.4;
      return [
        -a * x - 4 * y - 4 * z - y * y,
        -a * y - 4 * z - 4 * x - z * z,
        -a * z - 4 * x - 4 * y - x * x,
      ];
    },
  },
  thomas: {
    label: "Thomas",
    slow: 0x0fae8c,
    fast: 0xc8ff8a,
    gain: 0.62,
    dt: 0.05,
    flow: 150,
    start: [0.1, 0, 0],
    // b = 0.208186 kaosun tam esigi: yorunge birkac halkaya kilitlenip hep
    // ayni cizginin ustunden geciyor, orasi da beyaza yaniyordu.
    f: (x, y, z) => {
      const b = 0.18;
      return [Math.sin(y) - b * x, Math.sin(z) - b * y, Math.sin(x) - b * z];
    },
  },
};

const ATTRACTOR_IDS = Object.keys(ATTRACTORS);
const ATTRACTOR_OPTIONS = ATTRACTOR_IDS.map((id) => ({ id, label: ATTRACTORS[id].label }));

// Dorduncu derece Runge-Kutta. Duz Euler adimi yorungeyi her turda biraz
// disari itiyordu, sekil oldugundan sis cikiyordu.
function rk4(f, x, y, z, h) {
  const a = f(x, y, z);
  const b = f(x + (a[0] * h) / 2, y + (a[1] * h) / 2, z + (a[2] * h) / 2);
  const c = f(x + (b[0] * h) / 2, y + (b[1] * h) / 2, z + (b[2] * h) / 2);
  const d = f(x + c[0] * h, y + c[1] * h, z + c[2] * h);
  return [
    x + (h / 6) * (a[0] + 2 * b[0] + 2 * c[0] + d[0]),
    y + (h / 6) * (a[1] + 2 * b[1] + 2 * c[1] + d[1]),
    z + (h / 6) * (a[2] + 2 * b[2] + 2 * c[2] + d[2]),
  ];
}

function buildTrajectory(attractor) {
  const n = POINTS;
  const pos = new Float32Array(n * 3);
  // Her noktanin sirasi ve hizi (0..1).
  const info = new Float32Array(n * 2);
  const { f, dt } = attractor;
  let [x, y, z] = attractor.start;
  for (let i = 0; i < WARMUP; i++) {
    [x, y, z] = rk4(f, x, y, z, dt);
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    [x, y, z] = rk4(f, x, y, z, dt);
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const range = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1;
  const s = (CUBE_HALF * 1.8) / range;
  for (let i = 0; i < n * 3; i += 3) {
    pos[i] = (pos[i] - cx) * s;
    pos[i + 1] = (pos[i + 1] - cy) * s;
    pos[i + 2] = (pos[i + 2] - cz) * s;
  }
  // Hiz dagilimi carpik: birkac uc deger butun yorungeyi tek renge
  // sikistirmasin diye olcek %95'lik dilimden.
  const speed = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    const k = i * 3;
    speed[i] = Math.hypot(pos[k] - pos[k - 3], pos[k + 1] - pos[k - 2], pos[k + 2] - pos[k - 1]);
  }
  speed[0] = speed[1];
  const top = Float32Array.from(speed).sort()[Math.floor(n * 0.95)] || 1;
  for (let i = 0; i < n; i++) {
    info[i * 2] = i;
    info[i * 2 + 1] = Math.min(1, speed[i] / top);
  }
  return { positions: pos, info, count: n };
}

// Cizgiler toplamali karisiyor: yorunge sik gectigi yerde renk birikip
// beyaza dogru parliyor. Onceden derinlik 6 kovaya bolunup her kova tek
// bir opaklikla ciziliyordu; burada opaklik her noktada surekli.
const LINE_VS = `
  attribute vec2 aInfo;
  uniform float uNearD;
  uniform float uFarD;
  varying float vNear;
  varying float vIndex;
  varying float vSpeed;
  void main() {
    vIndex = aInfo.x;
    vSpeed = aInfo.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNear = 1.0 - clamp((-mv.z - uNearD) / (uFarD - uNearD), 0.0, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const LINE_FS = `
  uniform vec3 uSlow;
  uniform vec3 uFast;
  uniform float uGain;
  uniform float uReveal;
  uniform float uHead;
  uniform float uGap;
  uniform float uTail;
  uniform float uComet;
  varying float vNear;
  varying float vIndex;
  varying float vSpeed;
  void main() {
    if (vIndex > uReveal) discard;
    vec3 c = mix(uSlow, uFast, smoothstep(0.1, 0.95, vSpeed));
    float a = (0.05 + vNear * vNear * 0.5) * uGain;
    // Isigin ardindaki mesafe, adim cinsinden; her uGap adimda bir isik var.
    float behind = mod(uHead - vIndex, uGap);
    float comet = exp(-behind / uTail) * uComet;
    // Acilista cizimin ucu da ayni isikla ilerliyor.
    comet += exp(-(uReveal - vIndex) / 260.0) * 1.5 * step(uReveal, ${(POINTS - 1).toFixed(1)});
    vec3 hot = mix(uFast, vec3(1.0), 0.55);
    gl_FragColor = vec4(c * a + hot * comet * (0.35 + 0.65 * vNear) * 2.2, 1.0);
  }
`;

const HEAD_VS = `
  uniform float uSize;
  uniform float uNearD;
  uniform float uFarD;
  varying float vNear;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNear = 1.0 - clamp((-mv.z - uNearD) / (uFarD - uNearD), 0.0, 1.0);
    gl_PointSize = uSize * (0.55 + 0.9 * vNear);
    gl_Position = projectionMatrix * mv;
  }
`;

const HEAD_FS = `
  uniform vec3 uFast;
  uniform float uComet;
  varying float vNear;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-d * d * 5.0) * smoothstep(1.0, 0.7, d);
    gl_FragColor = vec4(mix(uFast, vec3(1.0), 0.6) * a * uComet * (0.5 + 1.5 * vNear), 1.0);
  }
`;

export default function Attractors() {
  const containerRef = useRef(null);
  const overlayRef = useRef(null);
  const [active, setActive] = useState("lorenz");
  // Yorunge bir sonraki tikte hesaplaniyor; hangi cekici icin hazir oldugu
  // tutuluyor, secim degisince "hazir" kendiliginden dusuyor.
  const [builtFor, setBuiltFor] = useState(null);
  const ready = builtFor === active;
  const webgl2 = useWebGL2();
  const unsupported = !webgl2;

  const trajRef = useRef(null);
  const attractorRef = useRef(ATTRACTORS.lorenz);

  // Eksen gostergesi ve adim etiketi canvas'a ciziliyor, data-chrome ile
  // gizlenemiyor; H durumunu cizim dongusune ref ile tasiyoruz.
  const chromeHidden = useLabKeys(ATTRACTOR_IDS, setActive);
  const chromeHiddenRef = useRef(false);
  useEffect(() => {
    chromeHiddenRef.current = chromeHidden;
  }, [chromeHidden]);

  useEffect(() => {
    const id = setTimeout(() => {
      trajRef.current = buildTrajectory(ATTRACTORS[active]);
      attractorRef.current = ATTRACTORS[active];
      setBuiltFor(active);
    }, 0);
    return () => clearTimeout(id);
  }, [active]);

  useEffect(() => {
    const container = containerRef.current;
    const overlay = overlayRef.current;
    const octx = overlay.getContext("2d");

    const state = {
      yaw: 0.7,
      pitch: -0.35,
      vy: 0.0015,
      vp: 0,
      zoom: 1,
      dragging: false,
      lastX: 0,
      lastY: 0,
      lastInteractT: 0,
      width: 0,
      height: 0,
      pointers: new Map(),
      pinchStart: 0,
      pinchZoomStart: 1,
    };

    // WebGL2 acilamayan tarayicida three hata firlatiyor, sayfa Next'in
    // genel hata ekranina dusuyordu. Henuz dinleyici kurulmadi, donmek yeter.
    if (!webgl2 || !hasWebGL2()) return;
    let renderer;
    try {
      // Sahne cok ornekli composer hedefine ciziliyor, ekrana yalniz tam ekran
      // ucgen gidiyor; tuvalin kendi MSAA'si bos yere bellek yerdi.
      renderer = new THREE.WebGLRenderer({ antialias: false });
    } catch {
      markWebGL2Unavailable();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 1);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 10, CAM_DIST * 4);
    camera.position.set(0, 0, CAM_DIST);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uSlow: { value: new THREE.Color() },
        uFast: { value: new THREE.Color() },
        uNearD: { value: NEAR_D },
        uFarD: { value: FAR_D },
        uGain: { value: LINE_GAIN },
        uReveal: { value: 0 },
        uHead: { value: 0 },
        uGap: { value: COMET_GAP },
        uTail: { value: 60 },
        uComet: { value: 0 },
      },
      vertexShader: LINE_VS,
      fragmentShader: LINE_FS,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    const headMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uFast: material.uniforms.uFast,
        uComet: material.uniforms.uComet,
        uNearD: material.uniforms.uNearD,
        uFarD: material.uniforms.uFarD,
        uSize: { value: 12 },
      },
      vertexShader: HEAD_VS,
      fragmentShader: HEAD_FS,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    const headGeometry = new THREE.BufferGeometry();
    const headPositions = new THREE.BufferAttribute(new Float32Array(COMETS * 3), 3);
    headPositions.setUsage(THREE.DynamicDrawUsage);
    headGeometry.setAttribute("position", headPositions);

    // Isik 8 bit yerine yarim float hedefte birikiyor: sik gecilen yerler
    // kirpilmak yerine ton eslemeyle beyaza dogru yumusakca doyuyor.
    const composer = new EffectComposer(
      renderer,
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
    );
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 0.5);
    composer.addPass(bloom);
    const output = new OutputPass();
    composer.addPass(output);

    // Donus matrisi elle yaziliyor: onceki Canvas 2D projeksiyonuyla
    // birebir ayni gorunum (baslangic acisi, surukleme yonu) korunsun diye.
    const line = new THREE.Line(new THREE.BufferGeometry(), material);
    line.matrixAutoUpdate = false;
    line.frustumCulled = false;
    line.visible = false;
    scene.add(line);
    const heads = new THREE.Points(headGeometry, headMaterial);
    heads.matrixAutoUpdate = false;
    heads.frustumCulled = false;
    heads.visible = false;
    scene.add(heads);

    function syncGain() {
      const side = Math.min(state.width, state.height) * renderer.getPixelRatio();
      const fit = Math.max(0.5, Math.min(2.4, side / 800));
      material.uniforms.uGain.value = LINE_GAIN * attractorRef.current.gain * fit;
    }

    let uploaded = null;
    // Cizimin acilisi ve isiklarin yolu, saniye cinsinden.
    let age = 0;
    function syncTrajectory() {
      const traj = trajRef.current;
      if (traj === uploaded) return;
      uploaded = traj;
      // Ayni geometride attribute degistirmek eski GPU tamponunu sizdiriyor;
      // her cekici icin yeni geometri, eskisi dispose.
      line.geometry.dispose();
      line.geometry = new THREE.BufferGeometry();
      if (!traj) {
        line.visible = false;
        heads.visible = false;
        return;
      }
      line.geometry.setAttribute("position", new THREE.BufferAttribute(traj.positions, 3));
      line.geometry.setAttribute("aInfo", new THREE.BufferAttribute(traj.info, 2));
      const u = material.uniforms;
      u.uSlow.value.setHex(attractorRef.current.slow);
      u.uFast.value.setHex(attractorRef.current.fast);
      syncGain();
      u.uTail.value = attractorRef.current.flow * 0.3;
      line.visible = true;
      heads.visible = true;
      age = 0;
    }

    // Yorunge acilista bastan sona ciziliyor, sonra uzerinde isiklar akiyor.
    // Hareketi azalt tercihinde ikisi de yok, sekil dogrudan duruyor.
    function advance(dt) {
      const traj = trajRef.current;
      if (!traj) return;
      age += dt;
      const u = material.uniforms;
      if (reduceMotion.matches) {
        u.uReveal.value = traj.count;
        u.uComet.value = 0;
        return;
      }
      const t = Math.min(1, age / REVEAL_SECONDS);
      u.uReveal.value = t < 1 ? (1 - Math.pow(1 - t, 2.2)) * (traj.count - 1) : traj.count;
      u.uComet.value = Math.min(1, Math.max(0, (age - REVEAL_SECONDS) / 1.2));
      const head = (age * attractorRef.current.flow) % COMET_GAP;
      u.uHead.value = head;
      for (let i = 0; i < COMETS; i++) {
        const at = head + i * COMET_GAP;
        const k = Math.min(traj.count - 2, Math.floor(at)) * 3;
        const m = at - Math.floor(at);
        const p = traj.positions;
        headPositions.setXYZ(
          i,
          p[k] + (p[k + 3] - p[k]) * m,
          p[k + 1] + (p[k + 4] - p[k + 1]) * m,
          p[k + 2] + (p[k + 5] - p[k + 2]) * m,
        );
      }
      headPositions.needsUpdate = true;
    }

    function updateCamera() {
      const focal = Math.min(state.width, state.height) * FOCAL_PER_PX * state.zoom;
      const fov = 2 * Math.atan(state.height / 2 / focal);
      camera.fov = THREE.MathUtils.radToDeg(fov);
      camera.aspect = state.width / Math.max(1, state.height);
      camera.updateProjectionMatrix();
    }

    function resize() {
      const rect = container.getBoundingClientRect();
      state.width = Math.max(1, rect.width);
      state.height = Math.max(1, rect.height);
      renderer.setSize(state.width, state.height, false);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(state.width, state.height);
      headMaterial.uniforms.uSize.value = 11 * renderer.getPixelRatio();
      syncGain();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      overlay.width = Math.floor(state.width * dpr);
      overlay.height = Math.floor(state.height * dpr);
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      updateCamera();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    function drawGnomon() {
      const ox = state.width - 56;
      const oy = state.height - 70;
      const len = 28;
      const cyy = Math.cos(state.yaw);
      const syy = Math.sin(state.yaw);
      const cpp = Math.cos(state.pitch);
      const spp = Math.sin(state.pitch);

      const axes = [
        { v: [1, 0, 0], rgb: "255, 110, 110", label: "x" },
        { v: [0, 1, 0], rgb: "130, 220, 150", label: "y" },
        { v: [0, 0, 1], rgb: "150, 170, 255", label: "z" },
      ];

      const tips = axes.map((a) => {
        const x = a.v[0];
        const y = a.v[1];
        const z = a.v[2];
        const x1 = x * cyy - z * syy;
        const z1 = x * syy + z * cyy;
        const y2 = y * cpp - z1 * spp;
        const z2 = y * spp + z1 * cpp;
        return {
          rgb: a.rgb,
          label: a.label,
          sx: ox + x1 * len,
          sy: oy - y2 * len,
          z: z2,
        };
      });
      tips.sort((a, b) => a.z - b.z);

      octx.fillStyle = "rgba(255,255,255,0.55)";
      octx.beginPath();
      octx.arc(ox, oy, 1.8, 0, Math.PI * 2);
      octx.fill();

      octx.lineWidth = 1.4;
      octx.font = "10px ui-monospace, monospace";
      octx.textAlign = "center";
      octx.textBaseline = "middle";
      for (const t of tips) {
        const depthNorm = Math.max(0, Math.min(1, (t.z + 1) / 2));
        const near = 1 - depthNorm;
        const alpha = 0.35 + near * 0.55;
        octx.strokeStyle = `rgba(${t.rgb}, ${alpha})`;
        octx.beginPath();
        octx.moveTo(ox, oy);
        octx.lineTo(t.sx, t.sy);
        octx.stroke();
        const lx = ox + (t.sx - ox) * 1.28;
        const ly = oy + (t.sy - oy) * 1.28;
        octx.fillStyle = `rgba(${t.rgb}, ${Math.min(1, alpha + 0.2)})`;
        octx.fillText(t.label, lx, ly);
      }
    }

    function drawOverlay() {
      octx.clearRect(0, 0, state.width, state.height);
      if (chromeHiddenRef.current) return;
      drawGnomon();
      const traj = trajRef.current;
      // Dar ekranda etiket sol alttaki secenek cubugunun altina giriyordu.
      if (!traj || state.width < 640) return;
      octx.fillStyle = "rgba(255,255,255,0.45)";
      octx.font = "11px ui-monospace, monospace";
      octx.textAlign = "right";
      octx.textBaseline = "alphabetic";
      octx.fillText(
        `${attractorRef.current.label}   ${traj.count.toLocaleString("tr")} adım`,
        state.width - 16,
        state.height - 18,
      );
    }

    function render(dt) {
      syncTrajectory();
      advance(dt);

      const cy = Math.cos(state.yaw);
      const sy = Math.sin(state.yaw);
      const cp = Math.cos(state.pitch);
      const sp = Math.sin(state.pitch);
      // Eski projeksiyon: once y ekseninde yaw, sonra x ekseninde pitch,
      // derinlik kameradan uzaga dogru pozitif. three'de kamera -z'ye baktigi
      // icin son satir ters isaretli.
      line.matrix.set(
        cy, 0, -sy, 0,
        -sp * sy, cp, -sp * cy, 0,
        -cp * sy, -sp, -cp * cy, 0,
        0, 0, 0, 1,
      );
      line.matrixWorldNeedsUpdate = true;
      heads.matrix.copy(line.matrix);
      heads.matrixWorldNeedsUpdate = true;

      updateCamera();
      composer.render();
      drawOverlay();
    }

    // Donus ve momentum 60 Hz kare birimiyle yazili; frames ile olcekleniyor.
    // Onceden kare basina uygulaniyordu, 144 Hz ekranda 2.4 kat hizli
    // donuyor ve momentum daha cabuk sonuyordu.
    //
    // Hareketi azalt tercihinde kendiliginden donme yok; surukleme ve
    // birakinca suren momentum kullanicinin kendi hareketi, aynen kaliyor.
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let prevT = 0;
    function loop(now) {
      const dt = prevT ? Math.min(0.1, (now - prevT) / 1000) : 0;
      prevT = now;
      const frames = dt * 60;
      const idle = !state.dragging && now - state.lastInteractT > 2500;
      if (idle) {
        if (!reduceMotion.matches) state.yaw += 0.0015 * frames;
      } else if (!state.dragging) {
        state.yaw += state.vy * frames;
        state.pitch += state.vp * frames;
        const decay = Math.pow(0.95, frames);
        state.vy *= decay;
        state.vp *= decay;
      }
      state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch));
      render(dt);
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    function onDown(e) {
      container.setPointerCapture?.(e.pointerId);
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.pointers.size === 1) {
        state.dragging = true;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        state.vy = 0;
        state.vp = 0;
      } else if (state.pointers.size === 2) {
        const pts = [...state.pointers.values()];
        state.pinchStart = Math.hypot(
          pts[0].x - pts[1].x,
          pts[0].y - pts[1].y,
        );
        state.pinchZoomStart = state.zoom;
        state.dragging = false;
      }
      state.lastInteractT = performance.now();
    }

    function onMove(e) {
      if (state.pointers.has(e.pointerId)) {
        state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (state.pointers.size === 2 && state.pinchStart > 0) {
        const pts = [...state.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        state.zoom = Math.max(
          0.4,
          Math.min(5, state.pinchZoomStart * (d / state.pinchStart)),
        );
        state.lastInteractT = performance.now();
        return;
      }
      if (!state.dragging) return;
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      const k = 0.006;
      state.yaw += dx * k;
      state.pitch -= dy * k;
      state.vy = dx * k * 0.5;
      state.vp = -dy * k * 0.5;
      state.lastInteractT = performance.now();
    }

    function onUp(e) {
      state.pointers.delete(e.pointerId);
      container.releasePointerCapture?.(e.pointerId);
      if (state.pointers.size < 2) state.pinchStart = 0;
      if (state.pointers.size === 0) {
        state.dragging = false;
      } else if (state.pointers.size === 1) {
        const rem = [...state.pointers.values()][0];
        state.lastX = rem.x;
        state.lastY = rem.y;
        state.dragging = true;
      }
      state.lastInteractT = performance.now();
    }

    // Olay basina sabit %8 adim trackpad'de kontrolsuzdu: tek kucuk kaydirma
    // onlarca olay uretip yakinligi sinirdan sinira savuruyordu. Adim artik
    // kaydirma miktariyla orantili; satir ve sayfa birimli olaylar piksele
    // cevriliyor. Fare centigi (100) ~%10. Trackpad'de iki parmakla
    // yakinlastirma ctrl+wheel olarak geliyor ve degerleri kucuk; on kat
    // carpanla parmak hareketiyle bire bir gidiyor. Ctrl basili fare tekerligi
    // de ctrl+wheel geliyor ama centik basina 100; siniri dar tutmasak tek
    // centik ~2.7 kat yakinlastiriyordu, simdi en fazla ~%22.
    function onWheel(e) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1;
      const lim = e.ctrlKey ? 20 : 150;
      const d = Math.max(-lim, Math.min(lim, e.deltaY * unit));
      const k = e.ctrlKey ? 0.01 : 0.001;
      state.zoom = Math.max(0.4, Math.min(5, state.zoom * Math.exp(-d * k)));
      state.lastInteractT = performance.now();
    }

    container.addEventListener("pointerdown", onDown);
    container.addEventListener("pointermove", onMove);
    container.addEventListener("pointerup", onUp);
    container.addEventListener("pointercancel", onUp);
    container.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      container.removeEventListener("pointerdown", onDown);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerup", onUp);
      container.removeEventListener("pointercancel", onUp);
      container.removeEventListener("wheel", onWheel);
      line.geometry.dispose();
      material.dispose();
      headGeometry.dispose();
      headMaterial.dispose();
      bloom.dispose();
      output.dispose();
      composer.dispose();
      renderer.dispose();
      // Baglami hemen birak, GPU bellegi cop toplayiciyi beklemesin.
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [webgl2]);

  return (
    <div className="absolute inset-0">
      {/* Tuvali three kendisi ekliyor; ad kapsayicida. */}
      <div
        ref={containerRef}
        role="img"
        aria-label={`${ATTRACTORS[active].label} çekicisinin çizimi`}
        className="absolute inset-0 touch-none select-none"
        style={{ cursor: "grab" }}
      />
      <canvas
        ref={overlayRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* data-chrome: sunucuda da ciziliyor, sayfanin markdown'ina girmesin. */}
      {!ready && !unsupported && (
        <div data-chrome className="fixed inset-0 flex items-center justify-center text-[12px] text-white/55 pointer-events-none">
          Yörünge hesaplanıyor...
        </div>
      )}

      {unsupported ? (
        <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm px-6 text-center">
          Tarayıcın bu deneyi çalıştıramıyor. Başka bir tarayıcıda ya da cihazda dene.
        </div>
      ) : (
        <div className="fixed bottom-4 left-4 z-30 flex flex-col gap-2 items-start">
          <div data-chrome className="text-[12px] text-white/60 px-1 pointer-events-none">
            <span className="pointer-coarse:hidden">Sürükleyerek döndür, tekerlekle yakınlaş.</span>
            <span className="hidden pointer-coarse:inline">Sürükleyerek döndür, iki parmakla yakınlaş.</span>
          </div>
          <LabOptionBar options={ATTRACTOR_OPTIONS} active={active} onSelect={setActive} />
        </div>
      )}
    </div>
  );
}
