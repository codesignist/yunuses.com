import * as THREE from "three";
import { AXES, BEATS_PER_SECOND, escapement, trainAngle } from "./movement";
import { LABELS, buildParts } from "./parts";
import { THEMES, createMaterials } from "./materials";
import { createMirrors } from "./mirrors";
import { createLens } from "./lens";
import { APPROACH, RAMP, speedAt, watchAfter, wavesAt } from "./slowmo";
import { createStudio } from "./studio";
import { createDialTexture } from "./dial";
import { SLOWDOWN, VIEWS } from "./views";

const FOV = 24;
const DAY = 86400;
const VIEW_SECONDS = 1.5;
// Agir cekime girerken kamera hedefe bu kadar aci kala variyor, kalanini
// zaman agirlasirken esapmanin cevresinde donerek kapatiyor.
const ORBIT = 0.8;
const ORBIT_TILT = 0.16;
const ORBIT_SECONDS = 4.1;
// Saatin geri kaldigi sureyi kapatma hizi; SYNCED icindeyse vuruslar gercek
// saniyelere oturuyor.
const CATCH_UP = 2.6;
const SYNCED = 0.2;
// Kopusta genisleyen bakis acisi. Esapman ekranda ayni boyda kaliyor, onu
// ve arkasi derinlesiyor.
const FOV_KICK = 15;
// Hareketin izi ne kadar suruyor, renkler agir cekimde ne kadar soguyor.
const TRAIL_SECONDS = 0.1;
const GRADE = 0.42;
const ROW = 44;
// Isik kutusunun yari genisligi / uzakligi: golgeler ne kadar yumusak.
const LIGHT_SIZE = 0.2;
const LIGHT_DIR = new THREE.Vector3(-0.42, 0.62, 0.95).normalize();
// Acilista saat biraz geride ve parcalari aralik; toplanirken yetisiyor.
const INTRO_LAG = 47 * 60;
const INTRO_OPEN = 0.34;

const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const secondsOfDay = () => {
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
};
// En yakin yonden fark: gece yarisini gecerken 24 saat geri sarmasin.
const lag = (target, clock) => ((((target - clock + DAY / 2) % DAY) + DAY) % DAY) - DAY / 2;

// Ana thread'i parcalar arasinda birakir; sayfadan cikildiysa kurulumu keser.
const GONE = Symbol("gone");
const createPause = (isGone) => async () => {
  await (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
  if (isGone()) throw GONE;
};

// Kurulum bitmeden sayfadan cikilirsa null doner.
export async function createScene(options) {
  try {
    return await build(options, createPause(options.isGone));
  } catch (error) {
    if (error === GONE) return null;
    throw error;
  }
}

async function build({ container, labels, renderer, themeId, viewId, reduceMotion, sound }, pause) {
  const maxRatio = Math.min(window.devicePixelRatio || 1, 2);
  let pixelRatio = maxRatio;
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  // Yumusatmayi malzemeler yapiyor (bkz. SHADOW_GLSL); ham derinlik gerekiyor.
  renderer.shadowMap.type = THREE.BasicShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 600);
  const kit = createMaterials();
  const { materials, wind } = kit;
  const parts = await buildParts(materials, pause);
  const dial = createDialTexture(renderer);
  materials.dial.map = dial.texture;

  // pivot saati dondurur, root parcalari odak noktasina gore kaydirir.
  const pivot = new THREE.Group();
  pivot.add(parts.root);
  scene.add(pivot);

  const key = new THREE.DirectionalLight(0xffffff, 1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.03;
  key.position.copy(LIGHT_DIR).multiplyScalar(90);
  key.shadow.camera.near = 20;
  key.shadow.camera.far = 170;
  key.layers.enableAll();
  scene.add(key);

  // Parcalar ust uste katmanlar. Onden arkaya cizilince arkada kalan
  // yuzeyler hic hesaplanmiyor; three kendi basina malzemeye gore siraliyor.
  let facing = 1;
  const nearness = new Map();
  for (const u of Object.values(parts.units)) u.group.traverse((o) => o.isMesh && nearness.set(o, u.group));
  const layerOf = (o) => (o.userData.layer + nearness.get(o).position.z) * facing;
  renderer.setOpaqueSort((a, b) => layerOf(b.object) - layerOf(a.object));

  const mirrors = createMirrors({
    renderer,
    scene,
    root: parts.root,
    units: parts.units,
    uniforms: kit.mirrors,
    stand: kit.stand,
  });
  const lens = createLens(renderer);

  // --- Tema ---
  await pause();
  const studio = createStudio(renderer);
  let theme = THEMES.dark;
  function setTheme(id) {
    const known = id === "light" ? "light" : "dark";
    theme = THEMES[known];
    kit.applyTheme(known);
    lens.applyTheme(known);
    scene.environment = studio.light(known);
    scene.environmentIntensity = theme.env;
    key.intensity = theme.key;
    renderer.toneMappingExposure = theme.exposure;
    dial.draw(theme);
  }
  setTheme(themeId);
  let disposed = false;
  dial.ready.then(() => {
    if (!disposed) dial.draw(theme);
  });

  // --- Gorunum ---
  const size = { w: 1, h: 1 };
  function fitBuffers() {
    renderer.setSize(size.w, size.h, false);
    renderer.getDrawingBufferSize(kit.screen.value);
    mirrors.setSize(kit.screen.value.x, kit.screen.value.y);
    lens.setSize(kit.screen.value);
  }
  const isPortrait = () => size.w / size.h < 0.8;
  const viewOf = (id) => {
    const v = VIEWS[id];
    return isPortrait() && v.portrait ? { ...v, ...v.portrait } : v;
  };
  const poseOf = (id) => {
    const v = viewOf(id);
    const [w, h] = v.half;
    // Yanlarda bos yer kaliyorsa parcalar daha cok aciliyor.
    const wide = isPortrait() ? 1 : clamp((h * size.w) / (size.h * w), 1, 1.5);
    return {
      yaw: v.yaw,
      pitch: v.pitch,
      focus: [...v.focus],
      half: v.explode ? [w * wide, h] : [w, h],
      explode: v.explode * wide,
      zoom: 1,
    };
  };
  let current = viewId;
  let pose = poseOf(viewId);
  let from = null;
  let to = null;
  let progress = 1;
  const spin = { yaw: 0, pitch: 0 };
  // Agir cekim yayi: side hangi yandan, t gecen sure.
  let orbit = null;
  const orbitAt = () => {
    if (!orbit) return 0;
    const rise = smooth(clamp(orbit.t / 1.1, 0, 1));
    const left = 1 - clamp((orbit.t - 1) / (ORBIT_SECONDS - 1), 0, 1);
    return orbit.side * rise * left * left * left;
  };
  // Yayi durusa katip bitirir; kullanici tutunca ya da gorunum degisince
  // saat yerinden oynamasin.
  function endOrbit() {
    pose.yaw += orbitAt() * ORBIT;
    pose.pitch += Math.abs(orbitAt()) * ORBIT_TILT;
    orbit = null;
  }

  function setView(id) {
    endOrbit();
    current = id;
    from = { ...pose, focus: [...pose.focus], half: [...pose.half] };
    to = poseOf(id);
    // Kisa yoldan don: kullanici saati birkac tur cevirmis olabilir.
    const turn = Math.PI * 2;
    to.yaw += Math.round((from.yaw - to.yaw) / turn) * turn;
    progress = reduceMotion.matches ? 1 : 0;
    spin.yaw = 0;
    spin.pitch = 0;
    if (progress === 1) pose = to;
    if (VIEWS[id].speed < 1) {
      if (!reduceMotion.matches) orbit = { t: 0, side: to.yaw < from.yaw ? 1 : -1 };
      if (!slow) enterSlow();
    } else if (slow) leaveSlow();
  }

  function advanceView(dt) {
    if (orbit) {
      orbit.t += dt;
      if (orbit.t >= ORBIT_SECONDS) orbit = null;
    }
    if (progress < 1) {
      progress = Math.min(1, progress + dt / VIEW_SECONDS);
      const t = smooth(progress);
      for (const k of ["yaw", "pitch", "explode", "zoom"]) pose[k] = mix(from[k], to[k], t);
      for (const k of ["focus", "half"]) pose[k] = from[k].map((v, i) => mix(v, to[k][i], t));
      return;
    }
    pose.yaw += spin.yaw * dt;
    pose.pitch = clamp(pose.pitch + spin.pitch * dt, -1.45, 1.45);
    const decay = Math.exp(-3.2 * dt);
    spin.yaw *= decay;
    spin.pitch *= decay;
  }

  function resize() {
    const r = container.getBoundingClientRect();
    const before = isPortrait();
    size.w = Math.max(1, r.width);
    size.h = Math.max(1, r.height);
    fitBuffers();
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    const fresh = poseOf(current);
    if (before !== isPortrait()) {
      pose = fresh;
      progress = 1;
    } else if (progress === 1) {
      pose.half = fresh.half;
      pose.explode = fresh.explode;
    }
  }

  // --- Zaman ---
  // Gorunen zaman hep carklardan geliyor; bilgisayarin saati yalniz
  // hedef. Agir cekimde saat gercekten geri kaliyor, cikinca aradaki farkla
  // orantili hizlanip yetisiyor (bkz. slowmo.js).
  let clock = secondsOfDay() - (reduceMotion.matches ? 0 : INTRO_LAG);
  let speed = 1;
  let pace = "catching";
  let swing = clock;
  let intro = reduceMotion.matches ? 1 : 0;

  // start: zamanin koptugu an, hep bir vurusun ustunde. since: ondan beri
  // gecen gercek sure.
  let slow = null;
  let sinceReturn = Infinity;

  function enterSlow() {
    const wait = reduceMotion.matches ? 0 : APPROACH;
    const start = Math.ceil((clock + wait) * BEATS_PER_SECOND) / BEATS_PER_SECOND;
    slow = { start, since: clock - start, synced: pace === "steady" };
    sound.slowDown(start, start - clock);
  }

  function leaveSlow() {
    slow = null;
    sinceReturn = 0;
    const behind = Math.abs(lag(secondsOfDay(), clock));
    sound.speedUp(Math.log(Math.max(1, behind / SYNCED)) / CATCH_UP);
  }

  // real: iki kare arasindaki gercek sure, dt onun kisitlisi.
  function advanceTime(dt, real) {
    sinceReturn += dt;
    if (slow) {
      slow.since += real;
      clock = slow.start + (slow.since < 0 ? slow.since : watchAfter(slow.since));
      speed = speedAt(slow.since);
      pace = slow.since >= 0 ? "slow" : slow.synced ? "steady" : "catching";
    } else {
      const behind = lag(secondsOfDay(), clock);
      pace = Math.abs(behind) < SYNCED ? "steady" : "catching";
      if (reduceMotion.matches || Math.abs(behind) < 0.004) {
        clock += behind;
        speed = 1;
      } else {
        const k = 1 - Math.exp(-CATCH_UP * dt);
        const move = behind * k + dt * (1 - k);
        speed = dt > 0 ? move / dt : 1;
        clock += move;
      }
      clock = ((clock % DAY) + DAY) % DAY;
    }
    // Ibreler yetisirken balans kendi temposunda kaliyor; saniyede yuzlerce
    // salinim ekranda titreme olurdu.
    if (Math.abs(speed) > 1.6) swing += dt * 1.2;
    else swing = clock;
  }

  // Agir cekimin goruntusu. kick bakis acisi, grade renk, trail iz: hepsi
  // hedefine dogru kayiyor, yarida cikilinca da ziplamiyor.
  const effect = { kick: 0, grade: 0, trail: 0 };
  function advanceEffect(dt) {
    const since = slow ? slow.since : 0;
    const calm = reduceMotion.matches;
    const fast = slow ? (speedAt(since) * SLOWDOWN - 1) / (SLOWDOWN - 1) : 0;
    const near = slow ? clamp(1 + since / APPROACH, 0, 1) : 0;
    const kick = calm || !slow ? 0 : since < 0 ? smooth(near) : 1 - smooth(clamp(since / (RAMP + 0.4), 0, 1));
    const grade = slow && since > 0 ? 1 - fast : 0;
    effect.kick += (kick - effect.kick) * (1 - Math.exp(-12 * dt));
    effect.grade += (grade - effect.grade) * (1 - Math.exp(-5 * dt));
    if (grade === 0 && effect.grade < 0.002) effect.grade = 0;
    // Dalarken iz hafif, yoksa saat dumana donuyor; kopusta tam.
    const smear = since < 0 ? 0.35 * near : mix(0.35, 1, clamp(since / 0.15, 0, 1)) * Math.sqrt(fast);
    effect.trail = calm ? 0 : slow ? smear : 0.6 * clamp(1 - sinceReturn / 0.9, 0, 1);
  }

  const source = new THREE.Vector3();
  const centre = new THREE.Vector2();
  const NO_WAVES = [];
  let lensOn = false;
  function drawEffect(dt) {
    const active = effect.grade > 0 || effect.trail > 0;
    if (!active) {
      if (lensOn) lens.release();
      lensOn = false;
      return;
    }
    lensOn = true;
    const { x: w, y: h } = kit.screen.value;
    source.set(AXES.pallet.x, AXES.pallet.y, -0.8).applyMatrix4(parts.root.matrixWorld).project(camera);
    lens.render({
      centre: centre.set(((source.x + 1) / 2) * w, ((source.y + 1) / 2) * h),
      unit: ((h / 2) * camera.projectionMatrix.elements[5]) / camera.position.z,
      waves: slow && slow.since > 0 && !reduceMotion.matches ? wavesAt(clock, slow.start) : NO_WAVES,
      trail: effect.trail > 0 ? Math.exp(-dt / (TRAIL_SECONDS * effect.trail)) : 0,
      grade: effect.grade * GRADE,
    });
  }

  function turnWheels() {
    const e = escapement(swing);
    // Hizli sarimda esapman zinciri tutmuyor, carklar serbest donuyor.
    const seconds = swing === clock ? e.seconds : clock;
    for (const [name, group] of Object.entries(parts.rotors)) {
      const a = trainAngle(name, seconds);
      for (const g of group) g.rotation.z = a;
    }
    parts.lever.rotation.z = e.lever;
    parts.balance.rotation.z = e.theta;
    wind.value = e.theta;
  }

  // --- Yerlesim ---
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const qYaw = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let dragging = false;

  function place(now, dt) {
    const open = Math.max(pose.explode, (1 - smooth(intro)) * INTRO_OPEN);
    for (const u of Object.values(parts.units)) u.group.position.z = u.spread * open;

    // Elde tutulan saat gibi: imlece dogru cok hafif egiliyor.
    const follow = 1 - Math.exp(-4 * dt);
    const still = reduceMotion.matches || dragging;
    pointer.sx += ((still ? 0 : pointer.x) - pointer.sx) * follow;
    pointer.sy += ((still ? 0 : pointer.y) - pointer.sy) * follow;
    const sway = reduceMotion.matches ? 0 : 0.022;
    const yaw = pose.yaw + orbitAt() * ORBIT + pointer.sx * 0.07 + Math.sin(now * 0.00042) * sway;
    const pitch = pose.pitch + Math.abs(orbitAt()) * ORBIT_TILT + pointer.sy * 0.05 + Math.cos(now * 0.00033) * sway * 0.7;
    pivot.quaternion.copy(qPitch.setFromAxisAngle(X, pitch)).multiply(qYaw.setFromAxisAngle(Y, yaw));
    parts.root.position.set(-pose.focus[0], -pose.focus[1], -pose.focus[2]);
    // Aciliyorken cam yandan gorunuyor ve aynaya donuyor; arkasindakileri
    // ortmesin.
    materials.glass.uniforms.uGlare.value = theme.glare * mix(1, 0.3, open);

    camera.fov = FOV + FOV_KICK * effect.kick;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const fit = Math.max(pose.half[1] / tan, pose.half[0] / (tan * camera.aspect));
    // Telefonda alttaki dugmeler yer kapliyor, sahne biraz yukarida.
    const lift = isPortrait() ? (34 / size.h) * 2 * tan * (fit / pose.zoom) : 0;
    camera.position.set(0, -lift, fit / pose.zoom);
    camera.near = Math.max(0.5, camera.position.z - 60);
    camera.far = camera.position.z + 90;
    camera.updateProjectionMatrix();

    // Golge haritasi yalniz gorunen alana yayiliyor; yakin planda golge
    // kenarlari basamaklanmasin.
    const seen = (Math.hypot(1, camera.aspect) * tan * fit) / pose.zoom;
    const reach = Math.min(mix(17, 40, open), seen * 1.15 + 1);
    const s = key.shadow.camera;
    if (s.right !== reach) {
      s.left = s.bottom = -reach;
      s.right = s.top = reach;
      s.updateProjectionMatrix();
      kit.spread.value = ((s.far - s.near) * LIGHT_SIZE) / (2 * reach);
    }
    pivot.updateMatrixWorld();
    camera.updateMatrixWorld();
    facing = parts.root.matrixWorld.elements[10] < 0 ? -1 : 1;
  }

  // --- Etiketler ---
  // Eksen ekranda yatiksa etiketler ustte ve altta satirlara, dikse sagdaki
  // sutuna diziliyor.
  const v = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const side = new THREE.Vector3();
  const measured = new Map();
  let labelsShown = false;

  const project = (out) => {
    out.project(camera);
    return { x: ((out.x + 1) / 2) * size.w, y: ((1 - out.y) / 2) * size.h };
  };

  function placeLabels() {
    axis.set(0, 0, 1).applyQuaternion(pivot.quaternion);
    const flatness = Math.hypot(axis.x, axis.y);
    const strength = clamp((pose.explode - 0.82) / 0.18, 0, 1) * clamp((flatness - 0.42) / 0.16, 0, 1);
    if (strength === 0) {
      if (labelsShown) for (const el of labels.values()) el.style.opacity = "0";
      labelsShown = false;
      return;
    }
    labelsShown = true;
    const column = Math.abs(axis.y) > Math.abs(axis.x);
    pivot.updateMatrixWorld();

    // Satirlar butun parcalarin disinda duruyor, yalniz kendi parcalarinin
    // degil.
    let top = Infinity;
    let bottom = -Infinity;
    const items = LABELS.map((label) => {
      const el = labels.get(label.id);
      if (!measured.has(el)) measured.set(el, { w: el.offsetWidth, h: el.offsetHeight });
      const below = !column && Boolean(label.below);
      // Ekrandaki yukari ya da sag yonunun parcanin duzlemindeki izdusumu.
      side.set(column ? 1 : 0, column ? 0 : below ? -1 : 1, 0);
      side.addScaledVector(axis, -side.dot(axis)).normalize();
      const u = parts.units[label.unit];
      v.set(label.at.x, label.at.y, label.z + u.group.position.z).applyMatrix4(parts.root.matrixWorld);
      const hub = side.clone().multiplyScalar(-label.radius).add(v);
      const near = project(v.addScaledVector(side, label.radius));
      const far = project(hub);
      top = Math.min(top, near.y, far.y);
      bottom = Math.max(bottom, near.y, far.y);
      return { el, below, ...measured.get(el), ...near };
    });

    if (column) {
      const x = size.w - Math.max(...items.map((i) => i.w)) - 14;
      items.sort((a, b) => a.y - b.y);
      const gap = 40;
      let y = -Infinity;
      for (const item of items) {
        item.ly = Math.max(item.y, y + gap);
        y = item.ly;
      }
      const overflow = Math.max(0, y - (size.h - 176));
      for (const item of items) {
        item.ly -= overflow;
        item.el.style.transform = `translate(${x.toFixed(1)}px, ${(item.ly - item.h / 2).toFixed(1)}px)`;
        line(item.el, x - 8 - x, item.h / 2, item.x - x, item.y - item.ly + item.h / 2);
      }
    } else {
      for (const below of [false, true]) {
        const row = items.filter((i) => i.below === below).sort((a, b) => a.x - b.x);
        // Sagdan sola yerlesiyorlar. Bir etiket, kendi satirindaki ve daha
        // uzak satirlardaki etiketlerin solunda bitmek zorunda; uzaktakilerin
        // cizgisi yazisinin ustunden gecmesin.
        const starts = [];
        for (const item of row.reverse()) {
          const x = clamp(item.x, 12, size.w - item.w - 12);
          let level = starts.findIndex((_, i) => x + item.w + 12 < Math.min(...starts.slice(i)));
          if (level < 0) level = starts.length;
          starts[level] = x;
          item.lx = x;
          item.level = level;
        }
        // Sigmazsa satirlar birlikte kayiyor, ust uste binmiyor.
        const deepest = (starts.length - 1) * ROW;
        const first = below
          ? Math.min(bottom + 22, size.h - 96 - deepest)
          : Math.max(top - 22 - row[0].h, 62 + deepest);
        for (const item of row) {
          const x = item.lx;
          const y = first + (below ? 1 : -1) * item.level * ROW;
          item.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          line(item.el, item.x - x, below ? -6 : item.h + 6, item.x - x, item.y - y);
        }
      }
    }
    for (const item of items) item.el.style.opacity = strength.toFixed(2);
  }

  function line(el, x1, y1, x2, y2) {
    const [stroke, dot] = el.querySelectorAll("line, circle");
    stroke.setAttribute("x1", x1.toFixed(1));
    stroke.setAttribute("y1", y1.toFixed(1));
    stroke.setAttribute("x2", x2.toFixed(1));
    stroke.setAttribute("y2", y2.toFixed(1));
    dot.setAttribute("cx", x2.toFixed(1));
    dot.setAttribute("cy", y2.toFixed(1));
  }

  // --- Dongu ---
  let raf = 0;
  let last = -1;
  let frames = 0;
  let spent = 0;
  let adapted = 0;
  let lowered = 0;

  function frame(now) {
    const real = last < 0 ? 0 : Math.max(0, now - last) / 1000;
    const dt = Math.min(0.1, real);
    last = now;
    intro = Math.min(1, intro + dt / 2.4);
    advanceView(dt);
    advanceTime(dt, real);
    advanceEffect(dt);
    turnWheels();
    place(now, dt);
    mirrors.render(camera);
    renderer.render(scene, camera);
    drawEffect(dt);
    placeLabels();
    sound.update(pace, pace === "steady" ? secondsOfDay() : slow?.since, slow?.start);

    // Kare suresi tutarli sekilde yuksekse cozunurluk dusuyor.
    spent += dt;
    frames++;
    // Zaman agirlasirken bekliyor; tuvalin yeniden kurulmasi tam orada
    // takilma olarak gorunurdu.
    if (now - adapted > 1200 && frames > 20 && !orbit) {
      const average = spent / frames;
      let next = pixelRatio;
      if (average > 0.021 && pixelRatio > 1) {
        next = Math.max(1, pixelRatio - 0.25);
        lowered = now;
      } else if (average < 0.0125 && pixelRatio < maxRatio && now - lowered > 20000) {
        // Hemen geri cikmiyor; iki cozunurluk arasinda gidip gelmesin.
        next = Math.min(maxRatio, pixelRatio + 0.25);
      }
      if (next !== pixelRatio) {
        pixelRatio = next;
        renderer.setPixelRatio(pixelRatio);
        fitBuffers();
      }
      spent = 0;
      frames = 0;
      adapted = now;
    }
    raf = requestAnimationFrame(frame);
  }

  // Ekran kartinin elindeki isi bitirmesini bekler.
  async function drawn() {
    const gl = renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const limit = performance.now() + 3000;
    while (!disposed && performance.now() < limit && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
      await new Promise((r) => setTimeout(r, 8));
    }
    gl.deleteSync(fence);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  pose = poseOf(viewId);
  if (VIEWS[viewId].speed < 1) enterSlow();

  return {
    setView,
    setTheme,
    // Golgelendiriciler ana thread'i kilitlemeden derlenince basliyor.
    async start() {
      turnWheels();
      place(0, 0);
      await Promise.all([renderer.compileAsync(scene, camera), mirrors.compile(camera)]);
      // Isinma: ekran karti golgelendiricileri asil ilk cizimde hazirliyor.
      // Saat henuz gorunmezken cizdirip bekliyoruz, parcalar toplanirken
      // takilmasin.
      for (let i = 0; i < 2 && !disposed; i++) {
        mirrors.render(camera, true);
        renderer.render(scene, camera);
        lens.render({ centre, unit: 1, waves: NO_WAVES, trail: 0.5, grade: 0 });
        await drawn();
      }
      lens.release();
      if (!disposed) raf = requestAnimationFrame(frame);
    },
    drag(dx, dy, seconds) {
      endOrbit();
      if (progress < 1) {
        progress = 1;
        pose.explode = to.explode;
      }
      const k = 0.0062;
      pose.yaw += dx * k;
      pose.pitch = clamp(pose.pitch + dy * k, -1.45, 1.45);
      const rate = seconds > 0 ? k / seconds : 0;
      spin.yaw = mix(spin.yaw, clamp(dx * rate, -9, 9), 0.4);
      spin.pitch = mix(spin.pitch, clamp(dy * rate, -9, 9), 0.4);
    },
    hold(value) {
      dragging = value;
      if (value) {
        spin.yaw = 0;
        spin.pitch = 0;
      }
    },
    settle() {
      spin.yaw = 0;
      spin.pitch = 0;
    },
    zoom(factor) {
      pose.zoom = clamp(pose.zoom * factor, 0.5, 7);
    },
    look(x, y) {
      pointer.x = x;
      pointer.y = y;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      // three'nin PBR malzemeleri tek bir DFG LUT dokusunu paylasiyor ve
      // renderer ona dinleyici takiyor; birakmazsak renderer sayfa yenilenene
      // kadar yasiyor (ayni sorun Dragon'da).
      let lut = null;
      scene.traverse((o) => {
        if (!lut && o.material) lut = renderer.properties.get(o.material).uniforms?.dfgLUT?.value ?? null;
      });
      lut?.dispose();
      parts.dispose();
      mirrors.dispose();
      lens.dispose();
      kit.dispose();
      studio.dispose();
      key.dispose();
      scene.environment = null;
    },
  };
}
