// Physarum (civik mantar) simulasyonu, tamami GPU'da. Ilk surum islemcide
// 8 bin ajanla kare basina 6,7 milyon hucre isliyor, guclu bir makinede bile
// 4 fps'te kaliyordu.
//
// Her adimda:
//   1. ajanlar onlerini uc noktadan kokluyor, donup bir adim atiyor
//   2. bulunduklari yere iz birakiyorlar (toplamali nokta cizimi)
//   3. iz yayiliyor ve soluyor
// Konumlar simulasyon pikseli cinsinden, bir dokuda (x, y, aci).

import { buildingDensity, drawMask } from "./map";

const AGENT_W = 512;
const FOOD_W = 270;
// Yem bir noktadan cok uzakta da hissediliyor: dar bir cekirdek ve uzun kuyruk.
const FOOD_CORE = 60;
const FOOD_TAIL = 420;

const QUAD_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const AGENT_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uState;
uniform sampler2D uTrail;
uniform sampler2D uFood;
uniform sampler2D uMask;
uniform vec2 uSize;
uniform vec2 uPull;
uniform float uScale;
uniform uint uFrame;
out vec4 fragColor;

const float SENSOR_ANGLE = 0.38;
const float TURN = 0.8;
const float CAP = 3.5;

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

bool blocked(vec2 p) {
  if (p.x < 1.0 || p.y < 1.0 || p.x > uSize.x - 1.0 || p.y > uSize.y - 1.0) return true;
  return texture(uMask, p / uSize).r > 0.5;
}

float sense(vec2 p) {
  if (blocked(p)) return -1.0;
  vec2 uv = p / uSize;
  // Cok yogun iz daha cekici degil: tavan olmasa butun ajanlar tek noktada
  // topaklaniyor, ag kurulmuyor.
  float t = min(texture(uTrail, uv).r, CAP);
  return t + dot(texture(uFood, uv).rg, uPull);
}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uState, id, 0);
  vec3 r = vec3(pcg(uvec3(uvec2(id), uFrame))) / 4294967295.0;
  vec2 p = s.xy;
  float a = s.z;

  float reach = 9.0 * uScale;
  float f = sense(p + vec2(cos(a), sin(a)) * reach);
  float l = sense(p + vec2(cos(a - SENSOR_ANGLE), sin(a - SENSOR_ANGLE)) * reach);
  float q = sense(p + vec2(cos(a + SENSOR_ANGLE), sin(a + SENSOR_ANGLE)) * reach);

  if (f < l && f < q) a += (r.x < 0.5 ? -1.0 : 1.0) * TURN;
  else if (l > f && l > q) a -= TURN * (0.4 + 0.6 * r.x);
  else if (q > f && q > l) a += TURN * (0.4 + 0.6 * r.x);
  a += (r.y - 0.5) * 0.16;

  vec2 next = p + vec2(cos(a), sin(a)) * 1.4 * uScale;
  if (blocked(next)) a = r.z * 6.2831853;
  else p = next;

  // Az sayida ajan her adimda haritanin rastgele bir yerinde yeniden
  // basliyor; ag donup kalmiyor, yeni yemi bulabiliyor.
  if (r.z < 0.0006) {
    vec2 c = vec2(pcg(uvec3(uvec2(id.yx), uFrame ^ 77u)).xy) / 4294967295.0 * uSize;
    if (!blocked(c)) p = c;
  }
  fragColor = vec4(p, mod(a, 6.2831853), 1.0);
}`;

const DEPOSIT_VS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform vec2 uSize;
void main() {
  vec2 p = texelFetch(uState, ivec2(gl_VertexID % ${AGENT_W}, gl_VertexID / ${AGENT_W}), 0).xy;
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

const DEPOSIT_FS = `#version 300 es
precision highp float;
uniform float uAmount;
out vec4 fragColor;
void main() { fragColor = vec4(uAmount, 0.0, 0.0, 1.0); }`;

const DIFFUSE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTrail;
uniform sampler2D uMask;
uniform vec2 uTexel;
out vec4 fragColor;
void main() {
  float c = texture(uTrail, vUv).r;
  // Dort capraz bilinear ornek, 3x3 cekirdegin karsiligi.
  float n = 0.25 * (
    texture(uTrail, vUv + uTexel * vec2(-0.75, -0.75)).r +
    texture(uTrail, vUv + uTexel * vec2( 0.75, -0.75)).r +
    texture(uTrail, vUv + uTexel * vec2(-0.75,  0.75)).r +
    texture(uTrail, vUv + uTexel * vec2( 0.75,  0.75)).r);
  float wall = texture(uMask, vUv).r;
  fragColor = vec4(mix(c, n, 0.6) * 0.9 * (1.0 - wall), 0.0, 0.0, 1.0);
}`;

// Izin kalinligi yukseklik sayiliyor: egimden bir yuzey normali cikiyor, isik
// islak bir parlaklik birakiyor. Renk Physarum polycephalum'un kendi sarisi.
const SHOW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTrail;
uniform vec2 uTexel;
uniform vec4 uView;   // ekran uv -> harita uv: olcek.xy, kayma.zw
uniform float uGain;
uniform float uEdge;
uniform float uAspect;
out vec4 fragColor;

float height(vec2 uv) {
  float t = texture(uTrail, uv).r * uGain;
  return t / (1.0 + t);
}

vec3 ramp(float h) {
  vec3 c = mix(vec3(0.10, 0.055, 0.01), vec3(0.50, 0.27, 0.02), smoothstep(0.03, 0.34, h));
  c = mix(c, vec3(0.95, 0.68, 0.06), smoothstep(0.28, 0.62, h));
  return mix(c, vec3(1.0, 0.91, 0.46), smoothstep(0.58, 0.95, h));
}

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y) * uView.xy + uView.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { fragColor = vec4(0.0); return; }
  vec2 e = uTexel * 1.25;
  // Engel maskesinin basamaklari yakinlasinca kiyida tirtik tirtik
  // gorunuyordu; bes ornegin ortalamasi yumusatiyor.
  vec2 s = uTexel * 0.8;
  float h = 0.28 * height(uv) + 0.18 * (height(uv + s) + height(uv - s) + height(uv + vec2(s.x, -s.y)) + height(uv + vec2(-s.x, s.y)));
  vec2 grad = vec2(height(uv + vec2(e.x, 0.0)) - height(uv - vec2(e.x, 0.0)),
                   height(uv + vec2(0.0, e.y)) - height(uv - vec2(0.0, e.y)));
  vec3 n = normalize(vec3(-grad * 2.4, 1.0));
  vec3 light = normalize(vec3(-0.45, -0.6, 0.75));
  float diff = 0.72 + 0.42 * dot(n, light);
  float spec = pow(max(0.0, dot(n, normalize(light + vec3(0.0, 0.0, 1.0)))), 38.0);
  float a = smoothstep(0.035, 0.42, h);
  vec3 c = ramp(h) * diff + vec3(1.0, 0.95, 0.8) * spec * 0.34 * smoothstep(0.35, 0.8, h);
  vec2 d = min(uv, 1.0 - uv) * vec2(1.0, uAspect);
  a *= smoothstep(0.0, uEdge, min(d.x, d.y));
  fragColor = vec4(c * a, a);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p) || "baglanamadi";
    gl.deleteProgram(p);
    throw new Error(`physarum shader: ${log}`);
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const { name } = gl.getActiveUniform(p, i);
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

/**
 * @param simWidth  izin yatay cozunurlugu (dikeyi haritanin oranindan)
 * @param maxAgents tamponun boyu; kac tanesinin calistigi setAgents ile
 * @returns null: tarayici float dokuya cizemiyor
 */
export function createSim(gl, map, { simWidth, maxAgents }) {
  if (!gl.getExtension("EXT_color_buffer_float")) return null;
  const W = simWidth;
  const H = Math.round((simWidth * map.height) / map.width);
  const rowsMax = Math.ceil(maxAgents / AGENT_W);
  // Adim ve koklama mesafesi 1440'a gore ayarli; dusuk cozunurlukte ag ayni
  // sikilikta kalsin diye kuculuyor.
  const scale = W / 1440;
  let rows = rowsMax;
  let frame = 1;
  let pull = [0, 0];

  const agent = program(gl, QUAD_VS, AGENT_FS);
  const deposit = program(gl, DEPOSIT_VS, DEPOSIT_FS);
  const diffuse = program(gl, QUAD_VS, DIFFUSE_FS);
  const show = program(gl, QUAD_VS, SHOW_FS);
  const vao = gl.createVertexArray();
  const textures = [];
  const buffers = [];

  function texture(internal, w, h, format, type, data, filter) {
    const t = gl.createTexture();
    textures.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    return t;
  }
  function target(tex) {
    const f = gl.createFramebuffer();
    buffers.push(f);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, f };
  }

  // --- Harita dokulari ---
  const maskCanvas = drawMask(map, W, H);
  const maskPixels = maskCanvas.getContext("2d").getImageData(0, 0, W, H).data;
  const mask8 = new Uint8Array(W * H);
  for (let i = 0; i < mask8.length; i++) mask8[i] = maskPixels[i * 4];
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const maskTex = texture(gl.R8, W, H, gl.RED, gl.UNSIGNED_BYTE, mask8, gl.LINEAR);

  const FH = Math.round((FOOD_W * map.height) / map.width);
  const cell = map.width / FOOD_W;
  const density = buildingDensity(map, FOOD_W, FH, 5);
  const food = new Float32Array(FOOD_W * FH * 2);
  const foodTex = texture(gl.RG16F, FOOD_W, FH, gl.RG, gl.FLOAT, null, gl.LINEAR);
  function putFood(x, y, amount) {
    for (let j = 0; j < FH; j++) {
      for (let i = 0; i < FOOD_W; i++) {
        const d = Math.hypot((i + 0.5) * cell - x, (j + 0.5) * cell - y);
        const v = 0.6 * Math.exp(-((d / FOOD_CORE) ** 2)) + 0.4 / (1 + (d / FOOD_TAIL) ** 2) ** 2;
        food[(j * FOOD_W + i) * 2] += v * amount;
      }
    }
  }
  function uploadFood() {
    gl.bindTexture(gl.TEXTURE_2D, foodTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FOOD_W, FH, gl.RG, gl.FLOAT, food);
  }

  // --- Ajanlar ve iz ---
  const makeState = () => target(texture(gl.RGBA32F, AGENT_W, rowsMax, gl.RGBA, gl.FLOAT, null, gl.NEAREST));
  const makeTrail = () => target(texture(gl.R16F, W, H, gl.RED, gl.HALF_FLOAT, null, gl.LINEAR));
  let state = [makeState(), makeState()];
  let trail = [makeTrail(), makeTrail()];

  function reset() {
    food.fill(0);
    for (let i = 0; i < density.length; i++) food[i * 2 + 1] = density[i];
    for (const p of map.places) putFood(p.x, p.y, 0.6 + p.weight * 0.08);
    uploadFood();

    // Mantar yerlesimlerden buyumeye basliyor: ajanlarin cogu bir
    // yerlesimin cevresinde, kalani haritaya serpili.
    const init = new Float32Array(AGENT_W * rowsMax * 4);
    const total = map.places.reduce((s, p) => s + p.weight, 0);
    const free = (x, y) => x > 1 && y > 1 && x < W - 1 && y < H - 1 && mask8[(y | 0) * W + (x | 0)] < 128;
    const k = W / map.width;
    for (let i = 0; i < AGENT_W * rowsMax; i++) {
      let x;
      let y;
      let tries = 0;
      do {
        if (Math.random() < 0.55 && tries < 8) {
          let r = Math.random() * total;
          const place = map.places.find((p) => (r -= p.weight) <= 0) ?? map.places[0];
          const a = Math.random() * Math.PI * 2;
          const d = Math.sqrt(Math.random()) * 110;
          x = (place.x + Math.cos(a) * d) * k;
          y = (place.y + Math.sin(a) * d) * k;
        } else {
          x = Math.random() * W;
          y = Math.random() * H;
        }
      } while (!free(x, y) && ++tries < 40);
      init[i * 4] = x;
      init[i * 4 + 1] = y;
      init[i * 4 + 2] = Math.random() * Math.PI * 2;
    }
    for (const s of state) {
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AGENT_W, rowsMax, gl.RGBA, gl.FLOAT, init);
    }
    gl.clearColor(0, 0, 0, 0);
    for (const t of trail) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.f);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  function bind(unit, tex, loc) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  function step() {
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);

    gl.useProgram(agent.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, state[1].f);
    gl.viewport(0, 0, AGENT_W, rows);
    bind(0, state[0].tex, agent.u.uState);
    bind(1, trail[0].tex, agent.u.uTrail);
    bind(2, foodTex, agent.u.uFood);
    bind(3, maskTex, agent.u.uMask);
    gl.uniform2f(agent.u.uSize, W, H);
    gl.uniform2f(agent.u.uPull, pull[0], pull[1]);
    gl.uniform1f(agent.u.uScale, scale);
    gl.uniform1ui(agent.u.uFrame, frame++);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    state = [state[1], state[0]];

    gl.useProgram(deposit.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trail[0].f);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    bind(0, state[0].tex, deposit.u.uState);
    gl.uniform2f(deposit.u.uSize, W, H);
    gl.uniform1f(deposit.u.uAmount, 0.55);
    gl.drawArrays(gl.POINTS, 0, AGENT_W * rows);
    gl.disable(gl.BLEND);

    gl.useProgram(diffuse.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trail[1].f);
    bind(0, trail[0].tex, diffuse.u.uTrail);
    bind(1, maskTex, diffuse.u.uMask);
    gl.uniform2f(diffuse.u.uTexel, 1 / W, 1 / H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    trail = [trail[1], trail[0]];
  }

  /** view: {x, y, w, h} ekranin gosterdigi dunya dikdortgeni */
  function render(view, visible) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!visible) return;
    gl.bindVertexArray(vao);
    gl.useProgram(show.p);
    bind(0, trail[0].tex, show.u.uTrail);
    gl.uniform2f(show.u.uTexel, 1 / W, 1 / H);
    gl.uniform4f(show.u.uView, view.w / map.width, view.h / map.height, view.x / map.width, view.y / map.height);
    gl.uniform1f(show.u.uGain, 0.42);
    gl.uniform1f(show.u.uEdge, 90 / map.width);
    gl.uniform1f(show.u.uAspect, map.height / map.width);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    maxAgents: rowsMax * AGENT_W,
    reset,
    step,
    render,
    addFood(x, y) {
      putFood(x, y, 1.6);
      uploadFood();
    },
    setPull(places, buildings) {
      pull = [places, buildings];
    },
    setAgents(n) {
      rows = Math.max(1, Math.min(rowsMax, Math.round(n / AGENT_W)));
    },
    dispose() {
      for (const x of [agent, deposit, diffuse, show]) gl.deleteProgram(x.p);
      for (const t of textures) gl.deleteTexture(t);
      for (const f of buffers) gl.deleteFramebuffer(f);
      gl.deleteVertexArray(vao);
    },
  };
}
