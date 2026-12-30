import * as THREE from "three";
import { MAX_WAVES } from "./slowmo";

// Agir cekimin goruntusu: havadaki dalgalar isigi kiriyor, hareket iz
// birakiyor, renkler soguyor. Sahne her zamanki gibi ekrana ciziliyor, sonra
// o resim kopyalanip bukulerek uzerine yaziliyor. Boylece etki sifirken
// goruntu birebir ayni, girip cikarken atlama yok; diger gorunumlerde bu
// adim hic calismiyor.
const FRAGMENT = /* glsl */ `
uniform sampler2D uNow;
uniform sampler2D uPast;
uniform vec2 uSize;
uniform vec2 uCentre;
uniform float uUnit;
uniform vec2 uWaves[${MAX_WAVES}];
uniform float uTrail;
uniform float uGrade;
uniform vec3 uTint;
uniform vec4 uAir;
uniform vec4 uGlint;

void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 away = p - uCentre;
  float d = length(away);
  float r = d / uUnit;

  // Dalganin on yuzu disari, arka yuzu iceri kiriyor.
  float push = 0.0;
  float crest = 0.0;
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    float x = (r - uWaves[i].x) / (0.11 + uWaves[i].x * 0.028);
    float g = exp(-x * x);
    push += uWaves[i].y * x * g;
    crest += uWaves[i].y * g;
  }
  vec2 bend = away / max(d, 1.0) * push * uUnit * 0.24;

  // Renkler az farkli kiriliyor.
  vec4 now = texture2D(uNow, (p + bend) / uSize);
  now.r = texture2D(uNow, (p + bend * 1.3) / uSize).r;
  now.b = texture2D(uNow, (p + bend * 0.7) / uSize).b;

  float light = dot(now.rgb, vec3(0.3, 0.59, 0.11));
  now.rgb = mix(now.rgb, light * uTint, uGrade);

  // Bos yerde hava: kenarlara dogru koyulasan ince bir renk.
  vec2 q = p / uSize - 0.5;
  float air = uAir.a * uGrade * smoothstep(0.05, 0.6, dot(q, q) * 2.0);
  now += (1.0 - now.a) * vec4(uAir.rgb * air, air);

  // Dalganin parlakligi izin ustune; kopustaki ilk dalga dumanda kaybolmasin.
  now = mix(now, texture2D(uPast, p / uSize), uTrail);
  float shine = min(crest * uGlint.a, 0.45);
  gl_FragColor = now * (1.0 - shine) + vec4(uGlint.rgb, 1.0) * shine;
}
`;

// Ekran renginde (sRGB), tonlamadan sonra.
const LOOKS = {
  dark: { tint: [0.74, 1.1, 0.86], air: [0.03, 0.16, 0.09, 0.75], glint: [0.72, 1, 0.84, 0.26] },
  light: { tint: [0.8, 1.04, 0.89], air: [0.72, 0.83, 0.76, 0.8], glint: [0.36, 0.52, 0.44, 0.28] },
};

export function createLens(renderer) {
  const uniforms = {
    uNow: { value: null },
    uPast: { value: null },
    uSize: { value: new THREE.Vector2(1, 1) },
    uCentre: { value: new THREE.Vector2() },
    uUnit: { value: 1 },
    uWaves: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector2()) },
    uTrail: { value: 0 },
    uGrade: { value: 0 },
    uTint: { value: new THREE.Vector3() },
    uAir: { value: new THREE.Vector4() },
    uGlint: { value: new THREE.Vector4() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: FRAGMENT,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();

  // Ekranin kopyalari; yalniz agir cekimde yer kapliyorlar.
  let pictures = null;
  let hasPast = false;
  function release() {
    pictures?.forEach((t) => t.dispose());
    pictures = null;
    hasPast = false;
  }
  function prepare() {
    const { x, y } = uniforms.uSize.value;
    pictures = [0, 1].map(() => {
      const t = new THREE.FramebufferTexture(x, y);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      return t;
    });
    [uniforms.uNow.value, uniforms.uPast.value] = pictures;
  }

  return {
    setSize(size) {
      uniforms.uSize.value.copy(size);
      release();
    },
    applyTheme(id) {
      const look = LOOKS[id];
      uniforms.uTint.value.fromArray(look.tint);
      uniforms.uAir.value.fromArray(look.air);
      uniforms.uGlint.value.fromArray(look.glint);
    },
    // Ekrandaki resmin uzerine. centre ve unit tuval pikselinde.
    render({ centre, unit, waves, trail, grade }) {
      if (!pictures) prepare();
      uniforms.uCentre.value.copy(centre);
      uniforms.uUnit.value = unit;
      uniforms.uWaves.value.forEach((v, i) => v.set(waves[i]?.radius ?? 0, waves[i]?.strength ?? 0));
      uniforms.uTrail.value = hasPast ? trail : 0;
      uniforms.uGrade.value = grade;
      renderer.copyFramebufferToTexture(pictures[0]);
      renderer.render(scene, camera);
      hasPast = trail > 0;
      if (hasPast) renderer.copyFramebufferToTexture(pictures[1]);
    },
    release,
    dispose() {
      release();
      geometry.dispose();
      material.dispose();
    },
  };
}
