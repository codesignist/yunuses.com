import * as THREE from "three";
import { mirrorUniforms } from "./mirrors";
import { STUDIO_GLSL, studioUniforms } from "./studio";

// Saatciligin kendi renkleri: rodyum kapli plaka, pirinc carklar, yakut
// taslar, isitilarak mavilestirilmis celik ibre ve vidalar. Koyu temada
// plaka rutenyum grisi, kadran siyah mine; mavi ibre orada okunmadigi icin
// parlak celik. Carklar ve taslar ayni.
// sheen kadranin, glare camin yansima gucu; env odanin, key ana isigin.
export const THEMES = {
  light: {
    plate: 0x9a9b9e,
    bridge: 0xb4b5b8,
    edge: 0xf0efec,
    brass: 0xd9a964,
    barrel: 0xdfb270,
    steel: 0xb9bbbf,
    blued: 0x1c3f9e,
    hand: 0x18348a,
    handMetal: 1,
    sheen: 0.55,
    marker: 0x18348a,
    glare: 0.55,
    dial: "#fbfaf7",
    ink: "#14161c",
    faintInk: "#7a7d86",
    env: 0.92,
    key: 2.1,
    exposure: 1,
  },
  dark: {
    plate: 0x5c5c60,
    bridge: 0x74757a,
    edge: 0xd2d3d6,
    brass: 0xd9a964,
    barrel: 0xdfb270,
    steel: 0xc0c2c6,
    blued: 0x4f7dff,
    hand: 0xf4f5f8,
    // Biraz boya: aynali celik, isigi yakalamadigi acida kararip kayboluyor.
    handMetal: 0.72,
    sheen: 0.32,
    marker: 0xf0f2f6,
    glare: 0.75,
    dial: "#0c0d10",
    ink: "#f3f1ea",
    faintInk: "#80838c",
    env: 0.9,
    key: 2.2,
    exposure: 1.05,
  },
};

// Yuzey islemesi. Metalin parlamasini rengi degil taslama izlerinin yonu
// belirliyor; her islem, yuzeydeki bir noktada izin hangi yone gittigini
// soyleyen tek bir fonksiyon. Parlama ize dik yonde uzuyor:
//   circular  carkin merkezi etrafinda halkalar, ustunde donen isik huzmesi
//   geneva    kopruler: yan yana kavisli seritler (Cote de Geneve)
const GRAIN = {
  circular: `
    vec2 grain(vec2 p) { return normalize(vec2(-p.y, p.x) + 1e-5); }
    float streak(vec2 p) { return length(p) * 34.0; }
  `,
  geneva: `
    vec2 grain(vec2 p) {
      vec2 q = vec2(p.x * 0.906 + p.y * 0.423, -p.x * 0.423 + p.y * 0.906);
      float a = (fract(q.x / 1.15) - 0.5) * 1.05;
      vec2 d = vec2(sin(a), cos(a));
      return vec2(d.x * 0.906 - d.y * 0.423, d.x * 0.423 + d.y * 0.906);
    }
    float streak(vec2 p) { return (p.x * 0.906 + p.y * 0.423) * 26.0; }
  `,
};

const PART_VARYINGS = `
  varying vec3 vPart;
  varying vec3 vPartNormal;
`;
const PART_FRAGMENT = `
  ${PART_VARYINGS}
  uniform mat3 normalMatrix;
  float flat_;
  float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

// Golge. Isik kaynagi bir nokta degil genis bir kutu: golge, onu dusuren
// parcaya yakinken keskin, uzaklastikca yumusak. Once cevredeki engellerin
// ortalama uzakligi bulunuyor, yari golgenin eni ondan cikiyor (PCSS).
// uSpread: derinlik farkini golge haritasindaki yaricapa ceviren oran.
const SHADOW_GLSL = `
  uniform float uSpread;
  float cover_;
  vec2 spiral(int i, float n, float turn) {
    float a = float(i) * 2.39996323 + turn;
    return vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / n);
  }
  float softShadow(sampler2D map, float bias, vec4 coord) {
    vec3 p = coord.xyz / coord.w;
    // Yuzeyin isiga gore egimi: genis yaricapta kendi kendini golgelemesin.
    vec3 dx = dFdx(p);
    vec3 dy = dFdy(p);
    float det = dx.x * dy.y - dx.y * dy.x;
    vec2 slope = abs(det) > 1e-12
      ? vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det
      : vec2(0.0);
    slope = clamp(slope, -0.7, 0.7);
    p.z += bias;
    cover_ = 0.0;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;

    // Duzensiz: sirali desen dokuma izi gibi gorunuyordu.
    float turn = hash2(floor(gl_FragCoord.xy)) * 6.2831853;
    float reach = uSpread * 0.045;
    float gap = 0.0;
    float hits = 0.0;
    for (int i = 0; i < 16; i++) {
      vec2 o = spiral(i, 16.0, turn) * reach;
      float d = p.z + dot(slope, o) - textureLod(map, p.xy + o, 0.0).r;
      if (d > 0.0) {
        gap += d;
        hits += 1.0;
      }
    }
    if (hits == 0.0) return 1.0;
    cover_ = hits / 16.0;
    float radius = clamp(gap / hits * uSpread, 0.0008, reach);
    float lit = 0.0;
    for (int i = 0; i < 32; i++) {
      vec2 o = spiral(i, 32.0, turn) * radius;
      lit += step(p.z + dot(slope, o), textureLod(map, p.xy + o, 0.0).r);
    }
    return lit / 32.0;
  }
`;
const SOFT_LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(
  /getShadow\( directionalShadowMap\[ i \][^)]*\)/,
  "softShadow( directionalShadowMap[ i ], directionalLightShadow.shadowBias, vDirectionalShadowCoord[ i ] )",
);

// Metal neredeyse yalniz yansitarak gorunuyor ve three yansimaya golge
// uygulamiyor: ust uste duran carklar ayni duzlemdeymis gibi duruyordu.
// Isigin golgesi ve ustteki parcalarin ortusu yansimayi da kisiyor.
const GROUND = `
  #if NUM_DIR_LIGHTS > 0
  {
    float lit = directLight.color.g / max(directionalLights[0].color.g, 1e-4);
    float ground = mix(0.4, 1.0, lit) * (1.0 - 0.45 * cover_);
    radiance *= ground;
    irradiance *= ground;
    #ifdef USE_CLEARCOAT
      clearcoatRadiance *= mix(0.6, 1.0, lit);
    #endif
  }
  #endif
`;

// Aynadan okuma (bkz. mirrors.js). Yuzeydeki nokta, aynalanmis goruntude
// ekranin yatay simetrigine dusuyor. blur: mip seviyesi; puruzlu yuzeyde
// dort ornekle yumusatiliyor.
const MIRROR_GLSL = `
  uniform vec2 uScreen;
  vec4 mirrored(sampler2D map, float blur, vec2 nudge) {
    vec2 at = gl_FragCoord.xy / uScreen + nudge;
    at.x = 1.0 - at.x;
    vec2 r = exp2(blur) / vec2(textureSize(map, 0));
    return 0.25 * (
      textureLod(map, at + r * vec2(0.9, 0.35), blur) + textureLod(map, at + r * vec2(-0.35, 0.9), blur) +
      textureLod(map, at + r * vec2(-0.9, -0.35), blur) + textureLod(map, at + r * vec2(0.35, -0.9), blur)
    );
  }
  void reflectOver(inout vec3 light, vec4 seen, float on) {
    light = light * (1.0 - seen.a * on) + seen.rgb * on;
  }
`;

// Butun parcalar bu yamadan geciyor. edits: [bolum, eklenecek kod]; mirror:
// ortam yansimasinin ustune islenen parca yansimasi.
const spread = { value: 1 };
const screen = { value: new THREE.Vector2(1, 1) };
function patch(material, key, { uniforms = {}, head = "", edits = [], vertex = [], mirror = "" } = {}) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uSpread: spread, uScreen: screen });
    let vs = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${PART_VARYINGS}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPart = position;\nvPartNormal = normal;");
    for (const [from, to] of vertex) vs = vs.replace(from, to);
    shader.vertexShader = vs;
    let fs = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PART_FRAGMENT}\n${SHADOW_GLSL}\n${mirror && MIRROR_GLSL}\n${head}`)
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\nflat_ = smoothstep(0.9, 0.99, abs(vPartNormal.z));",
      )
      .replace("#include <lights_fragment_begin>", SOFT_LIGHTS)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${GROUND}\n${mirror}`);
    for (const [chunk, code] of edits) fs = fs.replace(chunk, code.includes(chunk) ? code : `${chunk}\n${code}`);
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => `saat-${key}`;
  return material;
}

const ANISOTROPY_LENGTH = "material.anisotropy = length( anisotropyV );";

// Yalniz duz yuzeyler islenmis; pah ve kenarlar aynali.
const EDGE_HEAD = "uniform vec3 uEdge;\nuniform float uEdgeRoughness;";
const EDGE_COLOR = "diffuseColor.rgb = mix(uEdge, diffuseColor.rgb, flat_);";

function brushed(material, grain, uniforms) {
  return patch(material, grain, {
    uniforms,
    head: `${EDGE_HEAD}\n${GRAIN[grain]}`,
    edits: [
      ["flat_ = smoothstep(0.9, 0.99, abs(vPartNormal.z));", EDGE_COLOR],
      [
        "#include <roughnessmap_fragment>",
        `{
          float s = streak(vPart.xy);
          float fine = 1.0 - smoothstep(0.25, 0.9, fwidth(s));
          float line = mix(hash1(floor(s)), hash1(floor(s) + 1.0), smoothstep(0.0, 1.0, fract(s)));
          roughnessFactor += (line - 0.5) * 0.09 * fine;
          roughnessFactor = mix(uEdgeRoughness, roughnessFactor, flat_);
        }`,
      ],
      [
        "#include <normal_fragment_begin>",
        `{
          vec2 g = grain(vPart.xy);
          vec3 t = normalMatrix * mix(vec3(0.0, 0.0, 1.0), vec3(-g.y, g.x, 0.0), flat_);
          t = normalize(t - normal * dot(t, normal) + 1e-5);
          tbn = mat3(t, cross(normal, t), normal);
        }`,
      ],
      [
        "#include <lights_physical_fragment>",
        `/* #include <lights_physical_fragment> */\n${THREE.ShaderChunk.lights_physical_fragment.replace(
          ANISOTROPY_LENGTH,
          `${ANISOTROPY_LENGTH.slice(0, -1)} * flat_;`,
        )}`,
      ],
    ],
  });
}

// Ana plaka kumlanmis: mat, ince taneli. Onundeki ve arkasindaki carklari
// buzlu ayna gibi yansitiyor.
function frosted(material, uniforms, mirrors) {
  return patch(material, "frosted", {
    uniforms: {
      ...uniforms,
      uFront: mirrors.front.map,
      uFrontOn: mirrors.front.on,
      uBehind: mirrors.back.map,
      uBehindOn: mirrors.back.on,
    },
    mirror: `
      if (flat_ > 0.0) {
        bool front = vPartNormal.z > 0.0;
        vec4 seen = front ? mirrored(uFront, 1.6, grain_) : mirrored(uBehind, 1.6, grain_);
        reflectOver(radiance, seen, flat_ * (front ? uFrontOn : uBehindOn));
      }`,
    head: `${EDGE_HEAD}
      uniform sampler2D uFront;
      uniform sampler2D uBehind;
      uniform float uFrontOn;
      uniform float uBehindOn;
      vec2 grain_;
      float grit(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), f.x),
          f.y
        );
      }`,
    edits: [
      ["flat_ = smoothstep(0.9, 0.99, abs(vPartNormal.z));", EDGE_COLOR],
      ["#include <roughnessmap_fragment>", "roughnessFactor = mix(uEdgeRoughness, roughnessFactor, flat_);"],
      [
        "#include <normal_fragment_begin>",
        `{
          vec2 n = vec2(0.0);
          float scale = 41.0;
          for (int i = 0; i < 3; i++) {
            vec2 q = vPart.xy * scale;
            float fine = 1.0 - smoothstep(0.35, 1.2, fwidth(q.x) + fwidth(q.y));
            n += (vec2(grit(q), grit(q + 37.0)) - 0.5) * fine;
            scale *= 2.3;
          }
          normal = normalize(normal + normalMatrix * vec3(n * 0.07 * flat_, 0.0));
          grain_ = n * 0.004;
        }`,
      ],
    ],
  });
}

// Ibrelerin sirti var: iki yarisi isigi ayri yone kiriyor, ince bir celik
// serit tek duz renge donmuyor.
function ridged(material) {
  return patch(material, "ridged", {
    edits: [
      [
        "#include <normal_fragment_begin>",
        `{
          float side = clamp(vPart.x / max(0.015, fwidth(vPart.x)), -1.0, 1.0);
          normal = normalize(normal + normalMatrix * vec3(side * 0.3 * flat_, 0.0, 0.0));
        }`,
      ],
    ],
  });
}

// Yakut: isik icine girip kirmizi doniyor. Dik bakista derin ve koyu,
// kenara dogru parlak; arkadaki isigi da biraz geciriyor.
function gem(material) {
  return patch(material, "ruby", {
    edits: [
      [
        "#include <emissivemap_fragment>",
        `{
          vec3 v = normalize(vViewPosition);
          float facing = abs(dot(normalize(vNormal), v));
          vec3 inside = normalize(refract(-v, normalize(vNormal), 0.565));
          float glow = 0.5 + 0.5 * dot(inside, normalize(vec3(0.42, -0.62, -0.66)));
          totalEmissiveRadiance += vec3(0.62, 0.012, 0.05) * mix(0.75, 0.16, facing) * (0.35 + glow * glow);
        }`,
      ],
    ],
  });
}

// Kadran: parlak mine. Ibreleri ve isaretleri icinde gosteriyor. Baski yalniz
// on yuzde; arkadan bakinca rakamlar ters okunmasin.
function enamel(material, back, mirrors) {
  return patch(material, "enamel", {
    uniforms: { uBack: back, uDial: mirrors.dial.map, uDialOn: mirrors.dial.on },
    head: "uniform vec3 uBack;\nuniform sampler2D uDial;\nuniform float uDialOn;",
    mirror: `
      if (vPartNormal.z > 0.9) {
        reflectOver(radiance, mirrored(uDial, 2.0, vec2(0.0)), uDialOn);
        reflectOver(clearcoatRadiance, mirrored(uDial, 0.4, vec2(0.0)), uDialOn);
      }`,
    edits: [
      [
        "flat_ = smoothstep(0.9, 0.99, abs(vPartNormal.z));",
        "diffuseColor.rgb = mix(uBack, diffuseColor.rgb, step(0.5, vPartNormal.z));",
      ],
    ],
  });
}

// Saatin cami: hafif kubbeli safir. Kendisi gorunmuyor, odayi gosteriyor.
// Iki yuzu da yansitiyor; ic yuz daha duz oldugu icin pencere ust uste iki
// kez, biraz kayik gorunuyor. Yansima onleyici kaplama dik bakista maviye
// calan soluk bir iz birakiyor, egik bakista cam aynaya donuyor.
function createGlass(studio) {
  return new THREE.ShaderMaterial({
    uniforms: { ...studio.uniforms, uGlare: { value: 1 } },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vAxisW;
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = mat3(modelMatrix) * normal;
        vAxisW = mat3(modelMatrix)[2];
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform float uGlare;
      varying vec3 vNormalW;
      varying vec3 vAxisW;
      varying vec3 vWorld;
      ${STUDIO_GLSL}
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormalW);
        vec3 axis = normalize(vAxisW);
        float facing = clamp(dot(n, v), 0.0, 1.0);
        float graze = pow(1.0 - facing, 5.0);
        vec3 coat = mix(vec3(0.0105, 0.0115, 0.0145), vec3(1.0), graze);
        vec3 under = normalize(mix(axis, n, 0.88));
        vec3 light = coat * studioLight(reflect(-v, n)) + coat * 0.55 * studioLight(reflect(-v, under));
        // Camin kalinligi yandan bakinca gorunuyor, kenari arkasini karartiyor.
        float wall = 1.0 - smoothstep(0.2, 0.9, dot(n, axis));
        float rim = pow(1.0 - facing, 3.0);
        light *= uGlare;
        float cover = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
        gl_FragColor = vec4(light, min(1.0, cover + wall * 0.14 + rim * 0.3));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// Safir: yuzu neredeyse yok, kenari ve egik baktikca parlamasi var.
function crystal(material) {
  return patch(material, "crystal", {
    edits: [
      [
        "#include <opaque_fragment>",
        `{
          float graze = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
          diffuseColor.a = mix(0.42, 0.1 + 0.5 * graze * graze * graze, flat_);
        }
        #include <opaque_fragment>`,
      ],
    ],
  });
}

// Kil yay: serit sabit, ic ucu balansla donuyor, dis ucu kopruye bagli.
// Uzunlugu degismedigi icin sarildikca capi kuculuyor; yayin nefes almasi bu.
export const SPRING = { inner: 0.55, outer: 2.5, turns: 9, stud: 0 };

const springMaterial = (wind) =>
  patch(new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.28 }), "spring", {
    vertex: [
      [
        "#include <common>",
        `#include <common>
        attribute vec4 aRibbon;`,
      ],
      [
        "void main() {",
        `uniform float uWind;
        const float TURNS = ${(SPRING.turns * Math.PI * 2).toFixed(6)};
        void main() {`,
      ],
      [
        "#include <beginnormal_vertex>",
        `float s = aRibbon.x;
        float ang = ${SPRING.stud.toFixed(4)} - TURNS * (1.0 - s) + uWind * (1.0 - s);
        float squeeze = TURNS / (TURNS - uWind) - 1.0;
        float rad = mix(${SPRING.inner.toFixed(3)}, ${SPRING.outer.toFixed(3)}, s);
        rad += rad * squeeze * sin(s * PI) * 1.5;
        vec2 dir = vec2(cos(ang), sin(ang));
        vec3 objectNormal = vec3(dir * aRibbon.w, normal.z);`,
      ],
      ["#include <begin_vertex>", "vec3 transformed = vec3(dir * (rad + aRibbon.y), aRibbon.z);"],
    ],
    uniforms: { uWind: wind },
  });

export function createMaterials() {
  const edge = { value: new THREE.Color() };
  const brassEdge = { value: new THREE.Color() };
  const dialBack = { value: new THREE.Color() };
  const wind = { value: 0 };
  const polish = { value: 0.12 };
  const mirrors = mirrorUniforms();
  const room = studioUniforms();

  const metal = (roughness, anisotropy, grain, edgeColor = edge) =>
    brushed(
      new THREE.MeshPhysicalMaterial({ metalness: 1, roughness, anisotropy }),
      grain,
      { uEdge: edgeColor, uEdgeRoughness: polish },
    );
  const polished = (roughness) =>
    patch(new THREE.MeshPhysicalMaterial({ metalness: 1, roughness }), "plain");

  const materials = {
    plate: frosted(
      new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.4 }),
      { uEdge: edge, uEdgeRoughness: polish },
      mirrors,
    ),
    bridge: metal(0.3, 0.8, "geneva"),
    brass: metal(0.27, 0.78, "circular", brassEdge),
    barrel: metal(0.25, 0.82, "circular", brassEdge),
    wheel: metal(0.24, 0.75, "circular"),
    steel: polished(0.16),
    bezel: polished(0.06),
    marker: polished(0.05),
    blued: polished(0.12),
    hand: ridged(new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.12 })),
    spring: springMaterial(wind),
    ruby: gem(
      new THREE.MeshPhysicalMaterial({
        color: 0x7d0420,
        roughness: 0.12,
        ior: 1.77,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
      }),
    ),
    // Maymuncuk koprusu safir: altindaki esapman gorunsun diye.
    sapphire: crystal(
      new THREE.MeshPhysicalMaterial({
        color: 0xb9cbe6,
        roughness: 0.04,
        transparent: true,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        depthWrite: false,
      }),
    ),
    dial: enamel(
      new THREE.MeshPhysicalMaterial({
        roughness: 0.42,
        specularIntensity: 0.5,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      }),
      dialBack,
      mirrors,
    ),
    glass: createGlass(room),
  };

  // Aynalarda gorunen sade karsiliklar. Safir, cam ve kil yay aynaya
  // girmiyor.
  const stand = new Map();
  for (const [name, m] of Object.entries(materials)) {
    if (name === "sapphire" || name === "glass" || name === "spring") continue;
    stand.set(m, new THREE.MeshStandardMaterial({ metalness: m.metalness, roughness: Math.max(0.25, m.roughness) }));
  }

  function applyTheme(id) {
    const theme = THEMES[id];
    room.load(id);
    edge.value.setHex(theme.edge);
    brassEdge.value.setHex(theme.brass).lerp(new THREE.Color(0xffffff), 0.35);
    materials.plate.color.setHex(theme.plate);
    materials.bridge.color.setHex(theme.bridge);
    materials.brass.color.setHex(theme.brass);
    materials.barrel.color.setHex(theme.barrel);
    materials.wheel.color.setHex(theme.brass);
    materials.steel.color.setHex(theme.steel);
    materials.bezel.color.setHex(theme.edge);
    materials.marker.color.setHex(theme.marker);
    materials.spring.color.setHex(theme.blued);
    materials.blued.color.setHex(theme.blued);
    materials.hand.color.setHex(theme.hand);
    materials.hand.metalness = theme.handMetal;
    materials.dial.clearcoat = theme.sheen;
    dialBack.value.set(theme.dial);
    for (const [m, simple] of stand) {
      simple.color.copy(m === materials.dial ? dialBack.value : m.color);
      simple.metalness = m.metalness;
    }
  }

  function dispose() {
    for (const m of [...Object.values(materials), ...stand.values()]) {
      m.map?.dispose();
      m.dispose();
    }
  }

  return { materials, wind, mirrors, stand, spread, screen, applyTheme, dispose };
}
