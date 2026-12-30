import { BEATS_PER_SECOND, BEAT_SOUNDS } from "./movement";
import { RAMP, SOUND_LEVELS, realAfter, speedAt } from "./slowmo";
import { SLOWDOWN } from "./views";

const AHEAD = 0.12;

// Tik ve tak arasinda kucuk bir perde farki.
const pitchOf = (beat, i) => (beat % 2 ? 0.93 : 1) * [1.12, 0.94, 1][i];

// Saatin sesi. Her vurus uc kucuk tikirti: kilit aciliyor, dis tasi itiyor,
// carkin bir sonraki disi ote tasa dusuyor. Normal hizda kulak bunlari tek
// "tik" diye duyuyor, agir cekimde ayriliyorlar.
//
// Ses dosyasi yok, tikirti kisa bir gurultu ve iki rezonanstan. Kare
// zamanlamasina baglansa vuruslar titrerdi; hepsi ses saatine onceden
// yaziliyor.
export function createSound() {
  let context = null;
  let noise = null;
  let air = null;
  let hall = null;
  let out = null;
  let on = false;
  // Duzenli isleyis: son yazilan vurus, ses saatiyle saat farki.
  let lastBeat = -1;
  let offset = null;
  let settled = 0;
  // Agir cekim: kopusun ses saatindeki yeri ve siradaki tikirti.
  let origin = null;
  let next = null;
  // O an calan efektler; yarida cikilinca birlikte susuyorlar.
  let mood = null;

  function fill(seconds, channels, shape) {
    const length = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(channels, length, context.sampleRate);
    for (let c = 0; c < channels; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * shape(i / length);
    }
    return buffer;
  }

  function start() {
    context = new AudioContext();
    noise = fill(0.03, 1, (t) => Math.exp(-t * 7));
    air = fill(2, 1, () => 1);
    out = context.createGain();
    out.gain.value = 0;
    out.connect(context.destination);
    // Agir cekimin boslugu: tikirtilar buyuk bir salonda gibi uzuyor.
    hall = context.createConvolver();
    hall.buffer = fill(2.8, 2, (t) => Math.exp(-t * 6));
    const dull = context.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 1700;
    hall.connect(dull).connect(out);
  }

  const gainOf = (value) => {
    const gain = context.createGain();
    gain.gain.value = value;
    return gain;
  };
  const filterOf = (type, frequency, q) => {
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    return filter;
  };

  // depth: 0 normal hiz, 1 tam agir cekim. Zaman agirlastikca ses kalinlasip
  // uzuyor, altina kalp atisi gibi bir vurus giriyor. Yavaslarken inen sesin
  // altinda kalmasin diye arada daha gur.
  function click(when, beat, i, depth) {
    const at = Math.max(when, context.currentTime);
    const pitch = pitchOf(beat, i) * 0.5 ** depth;
    const source = context.createBufferSource();
    source.buffer = noise;
    source.playbackRate.value = 1 / (1 + 1.8 * depth);
    const gain = gainOf(SOUND_LEVELS[i] * (1 + 0.25 * depth + 3.2 * depth * (1 - depth)));
    for (const [freq, q, amount] of [
      [2700 * pitch, 7, 1],
      [6100 * pitch, 10, 0.5],
    ]) {
      source.connect(filterOf("bandpass", freq, q)).connect(gainOf(amount)).connect(gain);
    }
    gain.connect(out);
    source.start(at);
    if (depth < 0.1) return;

    gain.connect(gainOf(0.9 * depth)).connect(hall);
    if (i === 0) return;
    const thump = context.createOscillator();
    thump.frequency.setValueAtTime(150, at);
    thump.frequency.exponentialRampToValueAtTime(52, at + 0.12);
    const body = gainOf(0);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(0.22 * SOUND_LEVELS[i] * depth, at + 0.006);
    body.gain.exponentialRampToValueAtTime(0.0005, at + 0.45);
    thump.connect(body).connect(out);
    thump.start(at);
    thump.stop(at + 0.5);
  }

  function openMood() {
    hush();
    mood = { bus: gainOf(1), nodes: [] };
    mood.bus.connect(out);
  }
  function hush() {
    if (!mood) return;
    const now = context.currentTime;
    mood.bus.gain.setTargetAtTime(0, now, 0.07);
    for (const node of mood.nodes) node.stop(now + 0.6);
    mood = null;
  }

  // Bir kaynak, suzgeci ve kazanci; from'dan to'ya. level: [an, deger]
  // noktalari, aralari ustel.
  function voice(source, { type, sweep, q = 0.8, level, stop }) {
    const [from, to, f0, f1] = sweep;
    const filter = filterOf(type, f0, q);
    filter.frequency.setValueAtTime(f0, from);
    filter.frequency.exponentialRampToValueAtTime(f1, to);
    const gain = gainOf(0);
    gain.gain.setValueAtTime(0.0001, from);
    for (const [at, value] of level) gain.gain.exponentialRampToValueAtTime(value, at);
    source.connect(filter).connect(gain).connect(mood.bus);
    source.start(from);
    if (stop) source.stop(stop);
    mood.nodes.push(source);
    return gain;
  }
  function wind() {
    const source = context.createBufferSource();
    source.buffer = air;
    source.loop = true;
    return source;
  }
  function tone(type, from, to, f0, f1) {
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(f0, from);
    source.frequency.exponentialRampToValueAtTime(f1, to);
    return source;
  }

  // Agir cekim suresince cok hafif bir ugultu.
  function hum(from) {
    const bed = gainOf(0);
    bed.gain.setTargetAtTime(1, from, 0.9);
    bed.connect(mood.bus);
    for (const [freq, level] of [[55, 0.028], [55.3, 0.01], [110.3, 0.012], [165.2, 0.006]]) {
      const source = context.createOscillator();
      source.frequency.value = freq;
      source.connect(gainOf(level)).connect(bed);
      source.start();
      mood.nodes.push(source);
    }
    const breeze = wind();
    breeze.connect(filterOf("lowpass", 260, 0.5)).connect(gainOf(0.025)).connect(bed);
    breeze.start();
    mood.nodes.push(breeze);
    mood.hum = true;
  }

  const ready = () => on && context?.state === "running";

  return {
    // Dugmeye basilinca cagriliyor; tarayici sesi ancak o zaman aciyor.
    async set(value) {
      on = value;
      if (on && !context) start();
      if (!context) return;
      if (on) await context.resume().catch(() => {});
      if (!context) return;
      if (!on) hush();
      out.gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.02);
      lastBeat = -1;
      next = null;
    },

    // Zaman start aninda (saatin zamani), wait saniye sonra kopacak: nefes
    // gibi yukselen hava, derin bir vurus, sonra duran plak gibi inen ses.
    slowDown(start, wait) {
      origin = null;
      next = null;
      if (!ready()) return;
      const at = offset !== null && settled >= 24 ? offset + start : context.currentTime + wait;
      origin = at;
      openMood();
      const now = context.currentTime;
      if (at - now > 0.3) {
        voice(wind(), {
          type: "bandpass",
          sweep: [now, at, 260, 2800],
          level: [[now + 0.15, 0.012], [at - 0.02, 0.26], [at + 0.03, 0.0001]],
          stop: at + 0.05,
        });
      }
      const end = at + RAMP;
      for (const [type, f0, f1, level, length] of [
        ["sine", 125, 37, 0.34, 2.3],
        ["triangle", 250, 74, 0.08, 1.1],
      ]) {
        voice(tone(type, at, at + 0.7, f0, f1), {
          type: "lowpass",
          sweep: [at, at + 0.7, 900, 300],
          level: [[at + 0.012, level], [at + length, 0.0001]],
          stop: at + length + 0.05,
        });
      }
      // Perde zamanla ayni egride dusuyor.
      const drop = SLOWDOWN ** -0.62;
      for (const f0 of [98, 196, 197.4]) {
        voice(tone("sawtooth", at, end, f0, f0 * drop), {
          type: "lowpass",
          sweep: [at, end, 2600, 110],
          q: 2,
          level: [[at + 0.03, 0.065], [end - 0.5, 0.035], [end + 0.5, 0.0001]],
          stop: end + 0.55,
        });
      }
      voice(wind(), {
        type: "bandpass",
        sweep: [at, end, 3400, 110],
        level: [[at + 0.02, 0.2], [at + 0.25, 0.07], [end - 0.4, 0.05], [end + 0.4, 0.0001]],
        stop: end + 0.45,
      });
      hum(at + 1);
    },

    // Zaman geri geliyor: ayni sesin yukari cikani. Saat gercek zamana
    // yetistigi anda, seconds sonra bitiyor; ardindan tikler basliyor.
    speedUp(seconds) {
      origin = null;
      next = null;
      if (!ready()) return;
      openMood();
      const now = context.currentTime;
      const end = now + Math.min(3, Math.max(0.5, seconds));
      for (const f0 of [46, 92.6]) {
        voice(tone("sawtooth", now, end, f0, f0 * 7), {
          type: "lowpass",
          sweep: [now, end, 180, 2600],
          q: 2,
          level: [[end - 0.12, 0.05], [end + 0.05, 0.0001]],
          stop: end + 0.08,
        });
      }
      voice(wind(), {
        type: "bandpass",
        sweep: [now, end, 180, 4800],
        level: [[end - 0.1, 0.17], [end + 0.06, 0.0001]],
        stop: end + 0.08,
      });
    },

    // steady: saat zamani tutuyor, t gercek zaman; kare atlansa da vuruslar
    // yerinde. slow: agir cekim, t kopustan beri gecen sure, start kopus ani.
    // Ikisi de degilse ibreler yetismeye calisiyor, ses yok.
    update(pace, t, start) {
      if (!ready()) return;
      if (pace === "steady") {
        // currentTime blok blok ilerliyor; dogrudan kullaninca vuruslar 20 ms
        // oynuyordu. Iki saatin farki yavasca izleniyor.
        const raw = context.currentTime - t;
        if (offset === null || Math.abs(raw - offset) > 0.05) {
          offset = raw;
          settled = 0;
        } else {
          offset += (raw - offset) * Math.max(0.03, 1 / (settled + 1));
        }
        // Ses aygiti acilirken currentTime bir sure takiliyor.
        if (++settled < 24) return;
        const until = Math.floor((t + AHEAD) * BEATS_PER_SECOND);
        if (lastBeat < 0 || until < lastBeat || until - lastBeat > 3) lastBeat = until - 1;
        while (lastBeat < until) {
          lastBeat++;
          const at = offset + lastBeat / BEATS_PER_SECOND;
          // Baslarken gecmiste kalan vurus: uc tikirti ust uste binerdi.
          if (at + BEAT_SOUNDS[0] < context.currentTime) continue;
          BEAT_SOUNDS.forEach((d, i) => click(at + d, lastBeat, i, 0));
        }
        return;
      }
      lastBeat = -1;
      if (pace !== "slow") return;

      const raw = context.currentTime - t;
      if (origin === null || Math.abs(raw - origin) > 0.06) origin = raw;
      // Ses agir cekimdeyken acildiysa.
      if (!mood?.hum) {
        openMood();
        hum(context.currentTime);
      }
      // Kopustaki vurusu duzenli isleyis yazmisti, bir sonrakinden basliyor.
      next ??= (Math.round(start * BEATS_PER_SECOND) + 1) * BEAT_SOUNDS.length;
      for (; ; next++) {
        const beat = Math.floor(next / BEAT_SOUNDS.length);
        const i = next % BEAT_SOUNDS.length;
        const at = realAfter(beat / BEATS_PER_SECOND + BEAT_SOUNDS[i] - start);
        if (at > t + AHEAD) break;
        if (at > t - 0.03) click(origin + at, beat, i, -Math.log(speedAt(at)) / Math.log(SLOWDOWN));
      }
    },
    dispose() {
      context?.close().catch(() => {});
      context = null;
    },
  };
}
