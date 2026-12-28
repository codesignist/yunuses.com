// Akışkan çözücü, WebGL2. Adım sırası: girdap, girdap güçlendirme, ıraksama,
// basınç, basıncın çıkarılması, taşınma. Basınç adımı akışkanı sıkışmaz
// tutuyor: önceki sürümde yoktu, boya girdaba dönüşmek yerine sert kenarlarda
// yığılıyordu.
//
// Hız düşük, boya yüksek çözünürlükte. Hız yumuşak bir alan, boya ise gözün
// gördüğü ayrıntı.

const VELOCITY_SIDE = 192; // kısa kenar
const PRESSURE_STEPS = 22;
const PRESSURE_KEEP = 0.8;
const CURL = 14;
const VELOCITY_FADE = 0.16;
const BLOOM_LEVELS = 5;

const VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
`;

// Damga bir nokta değil, imlecin önceki konumundan şimdikine çizilen bir
// kapsül; hızlı harekette iz boncuk boncuk bölünmüyor.
const SPLAT = `${HEAD}
uniform sampler2D uTarget;
uniform vec3 uColor;
uniform vec2 uA;
uniform vec2 uB;
uniform float uRadius;
uniform float uAspect;
void main() {
  vec2 k = vec2(uAspect, 1.0);
  vec2 p = (vUv - uA) * k;
  vec2 d = (uB - uA) * k;
  float t = clamp(dot(p, d) / max(dot(d, d), 1e-8), 0.0, 1.0);
  p -= d * t;
  float f = exp(-dot(p, p) / uRadius);
  o = vec4(texture(uTarget, vUv).xyz + uColor * f, 1.0);
}`;

const CURL_FS = `${HEAD}
uniform sampler2D uVelocity;
uniform vec2 uTexel;
void main() {
  float l = texture(uVelocity, vUv - vec2(uTexel.x, 0.0)).y;
  float r = texture(uVelocity, vUv + vec2(uTexel.x, 0.0)).y;
  float b = texture(uVelocity, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uVelocity, vUv + vec2(0.0, uTexel.y)).x;
  o = vec4(0.5 * (r - l - t + b), 0.0, 0.0, 1.0);
}`;

const VORTICITY_FS = `${HEAD}
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform vec2 uTexel;
uniform float uDt;
void main() {
  float l = texture(uCurl, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uCurl, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uCurl, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uCurl, vUv + vec2(0.0, uTexel.y)).x;
  float c = texture(uCurl, vUv).x;
  vec2 f = 0.5 * vec2(abs(t) - abs(b), abs(r) - abs(l));
  f = f / (length(f) + 1e-4) * ${CURL.toFixed(1)} * c;
  f.y *= -1.0;
  vec2 v = texture(uVelocity, vUv).xy + f * uDt;
  o = vec4(clamp(v, -1000.0, 1000.0), 0.0, 1.0);
}`;

const DIVERGENCE_FS = `${HEAD}
uniform sampler2D uVelocity;
uniform vec2 uTexel;
void main() {
  vec2 c = texture(uVelocity, vUv).xy;
  float l = texture(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
  float t = texture(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
  // Kenarlar duvar: akış ekrandan çıkmak yerine kıvrılıp dönüyor.
  if (vUv.x - uTexel.x < 0.0) l = -c.x;
  if (vUv.x + uTexel.x > 1.0) r = -c.x;
  if (vUv.y - uTexel.y < 0.0) b = -c.y;
  if (vUv.y + uTexel.y > 1.0) t = -c.y;
  o = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}`;

const PRESSURE_FS = `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexel;
void main() {
  float l = texture(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  o = vec4((l + r + b + t - texture(uDivergence, vUv).x) * 0.25, 0.0, 0.0, 1.0);
}`;

const GRADIENT_FS = `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform vec2 uTexel;
void main() {
  float l = texture(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  o = vec4(texture(uVelocity, vUv).xy - vec2(r - l, t - b), 0.0, 1.0);
}`;

const ADVECT_FS = `${HEAD}
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uDt;
uniform float uFade;
void main() {
  vec2 p = vUv - uDt * texture(uVelocity, vUv).xy * uTexel;
  o = vec4(texture(uSource, p).xyz / (1.0 + uFade * uDt), 1.0);
}`;

const COPY_FS = `${HEAD}
uniform sampler2D uSource;
uniform float uGain;
void main() { o = vec4(texture(uSource, vUv).xyz * uGain, 1.0); }`;

// Işıma: parlak yerler kademeli küçültülüp geri toplanıyor.
const BRIGHT_FS = `${HEAD}
uniform sampler2D uSource;
void main() {
  vec3 c = texture(uSource, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  o = vec4(c * smoothstep(0.35, 1.3, m), 1.0);
}`;

const BLUR_FS = `${HEAD}
uniform sampler2D uSource;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(uSource, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSource, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSource, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSource, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  o = vec4(c * 0.25, 1.0);
}`;

const SHOW_FS = `${HEAD}
uniform sampler2D uDye;
uniform sampler2D uBloom;
uniform vec2 uTexel;
float lum(vec2 uv) {
  vec3 c = texture(uDye, uv).rgb;
  float l = dot(c, vec3(0.35, 0.45, 0.2));
  return l / (l + 0.6);
}
void main() {
  vec3 c = texture(uDye, vUv).rgb;
  // Boyanın yoğunluğu yükseklik sayılıyor; yandan gelen ışık kıvrımlara
  // ipek gibi bir hacim veriyor.
  vec2 g = vec2(lum(vUv + vec2(uTexel.x, 0.0)) - lum(vUv - vec2(uTexel.x, 0.0)),
                lum(vUv + vec2(0.0, uTexel.y)) - lum(vUv - vec2(0.0, uTexel.y)));
  vec3 n = normalize(vec3(-g * 7.0, 1.0));
  vec3 light = normalize(vec3(-0.5, 0.65, 0.7));
  float shade = clamp(0.35 + 0.93 * dot(n, light), 0.35, 1.45);
  float spec = pow(max(0.0, dot(n, normalize(light + vec3(0.0, 0.0, 1.0)))), 46.0);
  c = c * shade + c * spec * 0.55;
  c += texture(uBloom, vUv).rgb * 0.55;
  // Karışan boyalar kahverengiye dönüyor; doygunluk biraz geri veriliyor.
  c = max(vec3(0.0), mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, 1.22));
  // Yoğun yerler beyaza sertçe kırpılmadan doyuyor.
  c = 1.0 - exp(-c * 1.25);
  c = pow(c, vec3(0.86));
  // Koyu geçişlerdeki bantlaşmayı yarım basamaklık gürültü dağıtıyor.
  float d = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o = vec4(c + (d - 0.5) / 255.0, 1.0);
}`;

function compile(gl, src) {
  const p = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, src]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`flow shader: ${gl.getProgramInfoLog(p)}`);
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const { name } = gl.getActiveUniform(p, i);
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

/** @returns null: tarayıcı float dokuya çizemiyor */
export function createFluid(gl) {
  if (!gl.getExtension("EXT_color_buffer_float")) return null;
  const P = {
    splat: compile(gl, SPLAT),
    curl: compile(gl, CURL_FS),
    vorticity: compile(gl, VORTICITY_FS),
    divergence: compile(gl, DIVERGENCE_FS),
    pressure: compile(gl, PRESSURE_FS),
    gradient: compile(gl, GRADIENT_FS),
    advect: compile(gl, ADVECT_FS),
    copy: compile(gl, COPY_FS),
    bright: compile(gl, BRIGHT_FS),
    blur: compile(gl, BLUR_FS),
    show: compile(gl, SHOW_FS),
  };
  const vao = gl.createVertexArray();
  let S = null;
  let aspect = 1;

  function target(w, h, internal, format) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }
  const pair = (...a) => ({ read: target(...a), write: target(...a) });
  const swap = (d) => {
    const t = d.read;
    d.read = d.write;
    d.write = t;
  };
  const free = (t) => {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  };
  const freeAll = (s) => {
    for (const d of [s.velocity, s.pressure, s.dye]) {
      free(d.read);
      free(d.write);
    }
    for (const t of [s.curl, s.divergence, ...s.bloom]) free(t);
  };

  function bindPass(prog, dst, textures = {}) {
    gl.useProgram(prog.p);
    let unit = 0;
    for (const name in textures) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[name].tex);
      gl.uniform1i(prog.u[name], unit++);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
    gl.viewport(0, 0, dst ? dst.w : gl.drawingBufferWidth, dst ? dst.h : gl.drawingBufferHeight);
  }
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const texel = (prog, t) => gl.uniform2f(prog.u.uTexel, 1 / t.w, 1 / t.h);

  // Pencere boyutu değişince boya silinmiyor, yeni boya kopyalanıyor; tam
  // ekrana geçerken sahne kararıyordu.
  function resize(width, height, dyeSide) {
    aspect = width / height;
    const size = (side) =>
      aspect >= 1 ? [Math.round(side * aspect), side] : [side, Math.round(side / aspect)];
    const [vw, vh] = size(VELOCITY_SIDE);
    const [dw, dh] = size(dyeSide);
    if (S && S.dye.read.w === dw && S.dye.read.h === dh) return;
    const old = S;
    S = {
      velocity: pair(vw, vh, gl.RG16F, gl.RG),
      pressure: pair(vw, vh, gl.R16F, gl.RED),
      divergence: target(vw, vh, gl.R16F, gl.RED),
      curl: target(vw, vh, gl.R16F, gl.RED),
      dye: pair(dw, dh, gl.RGBA16F, gl.RGBA),
      bloom: Array.from({ length: BLOOM_LEVELS }, (_, i) =>
        target(Math.max(2, dw >> (i + 2)), Math.max(2, dh >> (i + 2)), gl.RGBA16F, gl.RGBA),
      ),
    };
    if (old) {
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      for (const key of ["velocity", "dye"]) {
        bindPass(P.copy, S[key].read, { uSource: old[key].read });
        gl.uniform1f(P.copy.u.uGain, 1);
        draw();
      }
      freeAll(old);
    }
  }

  /** a, b: 0..1 uv; force: hız alanına eklenen vektör; color: doğrusal RGB */
  function splat(a, b, force, color, radius) {
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);
    for (const [d, c, r] of [
      [S.velocity, [force[0], force[1], 0], radius * 1.6],
      [S.dye, color, radius],
    ]) {
      if (!c) continue;
      bindPass(P.splat, d.write, { uTarget: d.read });
      gl.uniform3f(P.splat.u.uColor, c[0], c[1], c[2]);
      gl.uniform2f(P.splat.u.uA, a[0], a[1]);
      gl.uniform2f(P.splat.u.uB, b[0], b[1]);
      gl.uniform1f(P.splat.u.uRadius, r);
      gl.uniform1f(P.splat.u.uAspect, aspect);
      draw();
      swap(d);
    }
  }

  function step(dt, dyeFade) {
    const { velocity, pressure, divergence, curl, dye } = S;
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);

    bindPass(P.curl, curl, { uVelocity: velocity.read });
    texel(P.curl, curl);
    draw();

    bindPass(P.vorticity, velocity.write, { uVelocity: velocity.read, uCurl: curl });
    texel(P.vorticity, curl);
    gl.uniform1f(P.vorticity.u.uDt, dt);
    draw();
    swap(velocity);

    bindPass(P.divergence, divergence, { uVelocity: velocity.read });
    texel(P.divergence, divergence);
    draw();

    // Önceki karenin basıncı iyi bir ilk tahmin; biraz söndürülüp kullanılıyor.
    bindPass(P.copy, pressure.write, { uSource: pressure.read });
    gl.uniform1f(P.copy.u.uGain, PRESSURE_KEEP);
    draw();
    swap(pressure);
    for (let i = 0; i < PRESSURE_STEPS; i++) {
      bindPass(P.pressure, pressure.write, { uPressure: pressure.read, uDivergence: divergence });
      texel(P.pressure, divergence);
      draw();
      swap(pressure);
    }

    bindPass(P.gradient, velocity.write, { uPressure: pressure.read, uVelocity: velocity.read });
    texel(P.gradient, divergence);
    draw();
    swap(velocity);

    for (const [d, fade] of [[velocity, VELOCITY_FADE], [dye, dyeFade]]) {
      bindPass(P.advect, d.write, { uVelocity: velocity.read, uSource: d.read });
      texel(P.advect, velocity.read);
      gl.uniform1f(P.advect.u.uDt, dt);
      gl.uniform1f(P.advect.u.uFade, fade);
      draw();
      swap(d);
    }
  }

  function render() {
    const { dye, bloom } = S;
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);
    bindPass(P.bright, bloom[0], { uSource: dye.read });
    draw();
    for (let i = 1; i < bloom.length; i++) {
      bindPass(P.blur, bloom[i], { uSource: bloom[i - 1] });
      texel(P.blur, bloom[i - 1]);
      draw();
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = bloom.length - 1; i > 0; i--) {
      bindPass(P.blur, bloom[i - 1], { uSource: bloom[i] });
      texel(P.blur, bloom[i]);
      draw();
    }
    gl.disable(gl.BLEND);
    bindPass(P.show, null, { uDye: dye.read, uBloom: bloom[0] });
    texel(P.show, dye.read);
    draw();
  }

  return {
    resize,
    splat,
    step,
    render,
    dispose() {
      if (S) freeAll(S);
      for (const k in P) gl.deleteProgram(P[k].p);
      gl.deleteVertexArray(vao);
    },
  };
}
