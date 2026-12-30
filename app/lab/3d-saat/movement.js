// Saatin mekanigi: dis sayilari, millerin yeri ve esapman. Burada three yok,
// yalniz geometri ve zaman. Hicbir carkin hizi elle yazilmiyor; balans
// saniyede bes kez vuruyor, gerisi dis sayilarindan cikiyor.
//
// Eksenler saate onden bakarken: x saga, y yukari, z bakana dogru. Aci
// pozitifse saat yonunun tersi.

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

export const BEATS_PER_SECOND = 5;

export const TEETH = {
  barrel: 80,
  centerPinion: 10,
  center: 80,
  thirdPinion: 10,
  third: 75,
  fourthPinion: 10,
  fourth: 80,
  escapePinion: 8,
  escape: 15,
  cannon: 15,
  minute: 45,
  minutePinion: 12,
  hour: 48,
};

// Modul: dis basina cap. Bir ciftin iki carki ayni modulde olmali.
export const MODULE = {
  barrel: 0.155,
  center: 0.125,
  third: 0.11,
  fourth: 0.095,
  motion: 0.075,
};

export const pitchRadius = (teeth, module) => (teeth * module) / 2;

// Bir tur kac saniye. Kacis carki her iki vurusta bir dis ilerliyor.
const escapePeriod = (2 * TEETH.escape) / BEATS_PER_SECOND;
const fourthPeriod = (escapePeriod * TEETH.fourth) / TEETH.escapePinion;
const thirdPeriod = (fourthPeriod * TEETH.third) / TEETH.fourthPinion;
const centerPeriod = (thirdPeriod * TEETH.center) / TEETH.thirdPinion;
const barrelPeriod = (centerPeriod * TEETH.barrel) / TEETH.centerPinion;
const minutePeriod = (centerPeriod * TEETH.minute) / TEETH.cannon;
const hourPeriod = (minutePeriod * TEETH.hour) / TEETH.minutePinion;

// Birbirine gecen her cark ters yone doner.
const TRAIN = {
  escape: { period: escapePeriod, dir: 1 },
  fourth: { period: fourthPeriod, dir: -1 },
  third: { period: thirdPeriod, dir: 1 },
  center: { period: centerPeriod, dir: -1 },
  barrel: { period: barrelPeriod, dir: 1 },
  minute: { period: minutePeriod, dir: 1 },
  hour: { period: hourPeriod, dir: -1 },
};

export function trainAngle(name, seconds) {
  const { period, dir } = TRAIN[name];
  return dir * TAU * ((seconds / period) % 1);
}

const polar = (o, r, a) => ({ x: o.x + r * Math.cos(a), y: o.y + r * Math.sin(a) });

// --- Esapman olculeri ---
export const ESCAPE_R = 2.4;
// Maymuncugun iki tasi 2.5 dis araligini, yani 60 dereceyi kavriyor. Tasin
// ucu carka tam tegetken maymuncuk mili r / cos(30) uzakta kaliyor.
const PALLET_DIST = ESCAPE_R / Math.cos(30 * D2R);
export const LEVER_DIST = 3;
export const PIN_ORBIT = 0.6;
// Balans pimi catalin icinde bu acilar arasinda; disinda balans serbest.
const LIFT = 34 * D2R;
export const BALANCE_AMPLITUDE = 215 * D2R;
const leverAt = (theta) =>
  -Math.atan2(PIN_ORBIT * Math.sin(theta), LEVER_DIST - PIN_ORBIT * Math.cos(theta));
const BANK = -leverAt(LIFT);

// --- Millerin yeri ---
// Balans saat 6'da; kacis hatti oradan sola yukari gidiyor. Saniye mili
// 9'un yaninda kaliyor, zemberek kutusu sagda kendine yer buluyor.
const ESCAPE_LINE = 150 * D2R;
const center = { x: 0, y: 0 };
const balance = { x: 0, y: -7.4 };
const pallet = polar(balance, LEVER_DIST, ESCAPE_LINE);
const escape = polar(pallet, PALLET_DIST, ESCAPE_LINE);
const fourth = polar(
  escape,
  pitchRadius(TEETH.fourth + TEETH.escapePinion, MODULE.fourth),
  115 * D2R,
);
const barrel = polar(
  center,
  pitchRadius(TEETH.barrel + TEETH.centerPinion, MODULE.barrel),
  25 * D2R,
);
const minute = polar(center, pitchRadius(TEETH.cannon + TEETH.minute, MODULE.motion), 62 * D2R);

// Ucuncu cark hem merkez carkina hem saniye miline geciyor: iki cemberin
// kesisimi, ustte kalani.
const third = (() => {
  const a = pitchRadius(TEETH.center + TEETH.thirdPinion, MODULE.center);
  const b = pitchRadius(TEETH.third + TEETH.fourthPinion, MODULE.third);
  const d = Math.hypot(fourth.x, fourth.y);
  const along = (a * a - b * b + d * d) / (2 * d);
  const off = Math.sqrt(a * a - along * along);
  const ux = fourth.x / d;
  const uy = fourth.y / d;
  return { x: ux * along + uy * off, y: uy * along - ux * off };
})();

export const AXES = { center, balance, pallet, escape, fourth, third, barrel, minute };

export const angleTo = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);

// Carki miline hangi aciyla takarsak disi esinin boslugune denk gelir.
// Surucunun disi temas noktasindaysa karsisinda bosluk olmali. Bir kez
// tutunca hep tutuyor, cunku ikisi ayni sayida dis geciriyor.
export function meshOffset({ from, to, driverTeeth, drivenTeeth, driverOffset = 0 }) {
  const dir = angleTo(from, to);
  const phase = ((dir - driverOffset) * driverTeeth) / TAU;
  return dir + Math.PI - ((0.5 - phase) * TAU) / drivenTeeth;
}

// --- Taslar ---
// Maymuncuk mili merkezli, maymuncuk ortadayken. Kose sirasi: kilit kosesi,
// birakma kosesi, birakma tarafi arka, kilit tarafi arka. Birakma kosesi daha
// derinde: dis egik yuzden gecerken tasi disari itip balansa guc veriyor.
const STONE_SPAN = 9.5 * D2R;
const LOCK = 0.11;
const IMPULSE = 0.19;
const toEscape = ESCAPE_LINE + Math.PI;
const travel = ESCAPE_R * Math.tan(30 * D2R) * BANK;

function stone(side) {
  const start = toEscape + side * 30 * D2R - STONE_SPAN / 2;
  const at = (angle, radius) => {
    const p = polar(escape, radius, angle);
    return [p.x - pallet.x, p.y - pallet.y];
  };
  const mid = start + STONE_SPAN / 2;
  const half = (ESCAPE_R * STONE_SPAN) / 2;
  const back = (sideways) => {
    const p = at(mid, ESCAPE_R + 1.05);
    return [p[0] - Math.sin(mid) * sideways, p[1] + Math.cos(mid) * sideways];
  };
  return [
    at(start, ESCAPE_R - LOCK + travel),
    at(start + STONE_SPAN, ESCAPE_R - LOCK - IMPULSE + travel),
    back(half),
    back(-half),
  ];
}
export const STONES = [stone(-1), stone(1)];

function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// Kacis carki maymuncugun izin verdigi kadar doner: her maymuncuk acisinda
// carki, bir disin ucu tasa dayanana kadar ilerletiyoruz. Kilit, itme ve
// dusme fazlari boylece kendiliginden cikiyor; agir cekimde dis tasin icinden
// gecmiyor. Sonuc iki tablo: maymuncuk + ve - yone donerken.
const SAMPLES = 160;
const PITCH = TAU / TEETH.escape;

function solveEscapement() {
  const step = 0.04 * D2R;
  const blocked = (wheel, lever) => {
    const c = Math.cos(-lever);
    const s = Math.sin(-lever);
    for (let k = 0; k < TEETH.escape; k++) {
      const tip = polar(escape, ESCAPE_R, wheel + k * PITCH);
      const dx = tip.x - pallet.x;
      const dy = tip.y - pallet.y;
      if (dx * dx + dy * dy > 4) continue;
      const x = dx * c - dy * s;
      const y = dx * s + dy * c;
      if (inside(STONES[0], x, y) || inside(STONES[1], x, y)) return true;
    }
    return false;
  };
  const settle = (wheel, lever) => {
    let w = wheel;
    let guard = 0;
    while (blocked(w, lever) && guard++ < 400) w -= step;
    guard = 0;
    while (!blocked(w + step, lever) && guard++ < 800) w += step;
    return w;
  };
  const sweep = (wheel, from, to) => {
    const out = new Float64Array(SAMPLES + 1);
    let w = wheel;
    for (let i = 0; i <= SAMPLES; i++) {
      w = settle(w, from + ((to - from) * i) / SAMPLES);
      out[i] = w;
    }
    return out;
  };
  // Bir tur bosa: tablo kararli duruma oturduktan sonra yaziliyor.
  let rest = settle(0, -BANK);
  rest = sweep(sweep(rest, -BANK, BANK)[SAMPLES], BANK, -BANK)[SAMPLES];
  const up = sweep(rest, -BANK, BANK);
  const down = sweep(up[SAMPLES], BANK, -BANK);
  return { rest, up, down };
}

const table = solveEscapement();
// Kacis carkinin miline takilis acisi: cift vurusta dis birinci tasta.
export const ESCAPE_OFFSET = table.rest;

const read = (arr, u) => {
  const f = Math.min(1, Math.max(0, u)) * SAMPLES;
  const i = Math.min(SAMPLES - 1, Math.floor(f));
  return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
};

// t: saniye. Cift vurusta balansin acisi artiyor, maymuncuk + yandan - yana
// geciyor; tek vurusta tersi. Donen seconds, carklarin gosterdigi zaman:
// gercek mekanik saatteki gibi surekli akmiyor, her vurusta bir adim atiyor.
const isEven = (n) => n % 2 === 0;

export function escapement(t) {
  const beats = t * BEATS_PER_SECOND;
  const theta = BALANCE_AMPLITUDE * Math.sin(Math.PI * beats);
  const nearest = Math.round(beats);
  let lever;
  let wheel;
  let beat;
  if (Math.abs(theta) < LIFT) {
    beat = nearest;
    lever = leverAt(theta);
    const u = (lever + BANK) / (2 * BANK);
    wheel = isEven(beat) ? read(table.down, 1 - u) - PITCH : read(table.up, u);
  } else {
    // Pim catalin disinda: maymuncuk son vurusun biraktigi yerde kilitli.
    beat = beats > nearest ? nearest : nearest - 1;
    lever = isEven(beat) ? -BANK : BANK;
    wheel = isEven(beat) ? table.rest : table.up[SAMPLES];
  }
  const turned = Math.floor(beat / 2) * PITCH + wheel - table.rest;
  return { theta, lever, seconds: (turned / TAU) * escapePeriod };
}

// Vurusun uc sesi: kilidin acilmasi, itme, disin ote tasa dusmesi. Balansin
// ortadan gecisine gore saniye.
export const BEAT_SOUNDS = [-0.8, 0, 0.75].map(
  (k) => Math.asin((k * LIFT) / BALANCE_AMPLITUDE) / (Math.PI * BEATS_PER_SECOND),
);
