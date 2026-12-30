import * as THREE from "three";

// Saatin durdugu oda. Metal ve cam yalniz yansittigi kadar gorunuyor;
// inandirici olmasi icin yansiyacak gercek bir yer lazim: solda cerceveli bir
// atolye penceresi, tepede genis bir isik kutusu, yanlarda serit isiklar ve
// aralarinda karanlik.
//
// Oda tek bir fonksiyon: verilen yonde ne kadar isik var. Metaller onu
// puruzluluge gore bulaniklastirilmis kup dokusundan, saatin cami dogrudan
// okuyor; ikisi ayni odayi gosteriyor.
//
// at: panelin yeri (merkeze bakiyor), size: en ve boy, soft: kenarin sonme
// payi, core: ortasinin parlakligi (1 duz, buyudukce kenarlar soluk),
// panes: pencerenin sutun ve satir sayisi. Sonraki oncekini ortuyor.
const STUDIOS = {
  dark: {
    floor: [0.006, 0.006, 0.008],
    horizon: [0.05, 0.05, 0.055],
    ceiling: [0.018, 0.018, 0.02],
    panels: [
      { at: [-6.4, 5.2, 6.6], size: [7.4, 6.6], power: 5, tint: 0xfbfbff, soft: 0.05, core: 1.6, panes: [3, 2] },
      { at: [8.4, 2.2, 5.2], size: [1.5, 11], power: 5.2, tint: 0xffe9cf, soft: 0.25 },
      { at: [5.2, 6.4, 6.4], size: [4.4, 3], power: 1.7, tint: 0xfff3e2, soft: 0.5 },
      { at: [0.5, 9.6, -1.5], size: [13, 6], power: 3, soft: 0.4 },
      { at: [-9.4, -1.6, 2.4], size: [1.7, 12], power: 4.6, tint: 0xeef2ff, soft: 0.3 },
      { at: [2.6, -8.4, 5.2], size: [9, 1.8], power: 1.5, tint: 0xffe2c4, soft: 0.5 },
      { at: [-7.6, 2, -6], size: [7, 9], power: 2.4, tint: 0xe9efff, soft: 0.4 },
      { at: [7.8, 1, -6], size: [3, 10], power: 2.6, tint: 0xffecd6, soft: 0.4 },
    ],
  },
  light: {
    floor: [0.1, 0.1, 0.103],
    horizon: [0.4, 0.402, 0.41],
    ceiling: [0.24, 0.242, 0.25],
    panels: [
      { at: [-6.4, 5.2, 6.6], size: [7.8, 7], power: 2.3, tint: 0xfcfcff, soft: 0.05, core: 1.4, panes: [3, 2] },
      { at: [8.4, 2.2, 5.2], size: [2, 11], power: 2.8, tint: 0xfff2e2, soft: 0.2 },
      { at: [5.2, 6.4, 6.4], size: [4.6, 3.4], power: 1.5, soft: 0.5 },
      { at: [0.5, 9.6, -1.5], size: [13, 6], power: 2.2, soft: 0.4 },
      { at: [-9.4, -1.6, 2.4], size: [2, 12], power: 2.8, soft: 0.3 },
      { at: [-7.6, 2, -6], size: [7, 9], power: 1.8, soft: 0.4 },
      { at: [7.8, 1, -6], size: [4, 10], power: 1.8, soft: 0.4 },
      // Siyah bayraklar: acik odada metali beyazda eritmeyen koyu yansimalar.
      { at: [5, -1.6, 7.6], size: [2.4, 9], power: 0.03, soft: 0.2 },
      { at: [-2.6, -7.4, 5.6], size: [13, 3], power: 0.05, soft: 0.3 },
    ],
  },
};
const MAX_PANELS = Math.max(...Object.values(STUDIOS).map((s) => s.panels.length));

export const STUDIO_GLSL = `
  uniform vec3 uFloor;
  uniform vec3 uHorizon;
  uniform vec3 uCeiling;
  uniform int uPanels;
  uniform vec4 uPanelAt[${MAX_PANELS}];
  uniform vec4 uPanelX[${MAX_PANELS}];
  uniform vec4 uPanelY[${MAX_PANELS}];
  uniform vec4 uPanelLight[${MAX_PANELS}];

  vec3 studioLight(vec3 d) {
    vec3 sum = mix(uHorizon, d.y < 0.0 ? uFloor : uCeiling, sqrt(abs(d.y)));
    for (int i = 0; i < ${MAX_PANELS}; i++) {
      if (i >= uPanels) break;
      vec3 at = uPanelAt[i].xyz;
      float along = dot(d, at);
      if (along <= 0.0) continue;
      vec3 hit = d * dot(at, at) / along - at;
      vec2 q = vec2(dot(hit, uPanelX[i].xyz), dot(hit, uPanelY[i].xyz));
      if (max(abs(q.x), abs(q.y)) >= 1.0) continue;
      vec2 e = 1.0 - smoothstep(vec2(1.0 - uPanelAt[i].w), vec2(1.0), abs(q));
      float core = uPanelLight[i].w;
      float light = mix(core, 1.0 / core, clamp(dot(q, q) * 0.6, 0.0, 1.0));
      vec2 panes = vec2(uPanelX[i].w, uPanelY[i].w);
      if (panes.x > 0.0) {
        // Cerceve: her camin cevresinde koyu cita.
        vec2 g = abs(fract((q * 0.5 + 0.5) * panes) - 0.5);
        vec2 bar = 1.0 - smoothstep(vec2(0.445), vec2(0.47), g);
        light *= mix(0.05, 1.0, bar.x * bar.y);
      }
      sum = mix(sum, uPanelLight[i].rgb * light, e.x * e.y);
    }
    return sum;
  }
`;

// Yeni bir uniform takimi; load ayni nesneleri degistiriyor, malzeme
// yeniden derlenmiyor.
export function studioUniforms() {
  const list = () => ({ value: Array.from({ length: MAX_PANELS }, () => new THREE.Vector4()) });
  const uniforms = {
    uFloor: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uCeiling: { value: new THREE.Vector3() },
    uPanels: { value: 0 },
    uPanelAt: list(),
    uPanelX: list(),
    uPanelY: list(),
    uPanelLight: list(),
  };
  const at = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const color = new THREE.Color();
  function load(id) {
    const { floor, horizon, ceiling, panels } = STUDIOS[id];
    uniforms.uFloor.value.set(...floor);
    uniforms.uHorizon.value.set(...horizon);
    uniforms.uCeiling.value.set(...ceiling);
    uniforms.uPanels.value = panels.length;
    panels.forEach(({ at: p, size, power, tint = 0xffffff, soft, core = 1, panes = [0, 0] }, i) => {
      at.set(...p);
      x.set(0, 1, 0).cross(at).normalize();
      y.crossVectors(at, x).normalize();
      color.setHex(tint).multiplyScalar(power);
      uniforms.uPanelAt.value[i].set(at.x, at.y, at.z, soft);
      uniforms.uPanelX.value[i].set(x.x, x.y, x.z, 0).multiplyScalar(2 / size[0]).setW(panes[0]);
      uniforms.uPanelY.value[i].set(y.x, y.y, y.z, 0).multiplyScalar(2 / size[1]).setW(panes[1]);
      uniforms.uPanelLight.value[i].set(color.r, color.g, color.b, core);
    });
  }
  return { uniforms, load };
}

// Odanin kup dokusu. Uretec ve malzeme sahne boyunca yasiyor; her tema
// degisiminde golgelendiriciler yeniden derlenmesin.
export function createStudio(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { uniforms, load } = studioUniforms();
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      ${STUDIO_GLSL}
      void main() {
        gl_FragColor = vec4(studioLight(normalize(vDir)), 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  });
  const geometry = new THREE.SphereGeometry(10, 48, 24);
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(geometry, material));
  const targets = new Map();

  return {
    light(id) {
      if (!targets.has(id)) {
        load(id);
        targets.set(id, pmrem.fromScene(room, 0, 0.1, 100, { size: 512 }));
      }
      return targets.get(id).texture;
    },
    dispose() {
      for (const t of targets.values()) t.dispose();
      pmrem.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
