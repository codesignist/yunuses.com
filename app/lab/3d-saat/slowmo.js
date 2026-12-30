import { BEATS_PER_SECOND, BEAT_SOUNDS } from "./movement";
import { SLOWDOWN } from "./views";

// Agir cekime giris. Kamera dalarken saat normal isliyor (APPROACH), sonra
// tam bir vurusta zaman kopuyor ve RAMP saniyede SLOWDOWN kat agirlasiyor.
// Hiz her an ayni oranda dusuyor; kulak da goz de yavaslamayi oran olarak
// duydugu icin inis duz geliyor.
//
// since: kopustan beri gecen gercek sure, oncesinde eksi. Hepsi kapali
// formul: goruntu ve ses ayni egriyi okuyor, kare atlansa da ayrismiyorlar.
export const APPROACH = 1.15;
export const RAMP = 2;

const FALL = Math.log(SLOWDOWN) / RAMP;
const RAMP_WATCH = (1 - 1 / SLOWDOWN) / FALL;

// Kopustan beri saatin kendi zamaninda gecen sure.
export const watchAfter = (since) =>
  since < RAMP ? (1 - Math.exp(-FALL * since)) / FALL : RAMP_WATCH + (since - RAMP) / SLOWDOWN;
// Tersi: saatin o anina gercekte ne zaman variliyor.
export const realAfter = (watch) =>
  watch < RAMP_WATCH ? -Math.log(1 - FALL * watch) / FALL : RAMP + (watch - RAMP_WATCH) * SLOWDOWN;
export const speedAt = (since) => (since < 0 ? 1 : Math.max(1 / SLOWDOWN, Math.exp(-FALL * since)));

// Dusme en gur, kilit en hafif.
export const SOUND_LEVELS = [0.35, 0.55, 1];

// Tikirtilarin havadaki dalgasi. Saatin zamaniyla yayiliyorlar: kopusta
// firlayip gidiyor, agir cekimde havada asili kaliyorlar.
const WAVE_SPEED = 45;
const WAVE_REACH = 13;
export const MAX_WAVES = 6;

// clock: saatin zamani, start: kopus ani. Yaricap parca olculerinde.
export function wavesAt(clock, start) {
  const waves = [];
  const first = Math.round(start * BEATS_PER_SECOND);
  for (let beat = Math.ceil(clock * BEATS_PER_SECOND); beat >= first && waves.length < MAX_WAVES; beat--) {
    for (let i = BEAT_SOUNDS.length - 1; i >= 0 && waves.length < MAX_WAVES; i--) {
      const radius = (clock - beat / BEATS_PER_SECOND - BEAT_SOUNDS[i]) * WAVE_SPEED;
      if (radius <= 0) continue;
      if (radius >= WAVE_REACH) return waves;
      const born = Math.min(1, radius / 0.5);
      const left = 1 - radius / WAVE_REACH;
      waves.push({ radius, strength: SOUND_LEVELS[i] * born * left * left * (beat === first ? 2 : 1) });
    }
  }
  return waves;
}
