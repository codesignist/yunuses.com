// Kirklareli haritasi: public/lab/physarum/data.json'i cozer, vektor katmanlari
// ekrana ve simulasyonun engel maskesine cizer. Bicim: scripts/_physarum-encode.mjs.

const COLORS = {
  land: "#07080b",
  building: "#1b1f27",
  buildingEdge: "#2b313c",
  water: "#10273f",
  waterEdge: "#1d4468",
  minor: "#171b22",
  major: "#252b35",
  // "Yollar" ve "Karşılaştır" gorunumunde gercek yol agi.
  roadMinor: "rgba(126, 178, 255, 0.34)",
  roadMajor: "rgba(168, 206, 255, 0.95)",
};

// Kopru, dereyi yol genisliginde kesiyor; mantar suyu yalniz oradan geciyor.
const RIVER_W = 7;
const BRIDGE_W = 11;

export async function loadMap(signal) {
  const res = await fetch("/lab/physarum/data.json", { signal });
  if (!res.ok) throw new Error(`harita ${res.status}`);
  const raw = await res.json();
  const q = raw.q;

  function toPath(list, close) {
    const path = new Path2D();
    for (const flat of list) {
      let x = 0;
      let y = 0;
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        if (i === 0) path.moveTo(x / q, y / q);
        else path.lineTo(x / q, y / q);
      }
      if (close) path.closePath();
    }
    return path;
  }

  return {
    width: raw.size[0],
    height: raw.size[1],
    buildingCount: raw.buildings.length,
    // Onemli yer once: etiketler ust uste binince arkadaki gizleniyor.
    places: raw.places
      .map(([name, x, y, weight]) => ({ name, x: x / q, y: y / q, weight }))
      .sort((a, b) => b.weight - a.weight),
    buildings: toPath(raw.buildings, true),
    waterPolys: toPath(raw.waterPolys, true),
    waterLines: toPath(raw.waterLines, false),
    bridges: toPath(raw.bridges, false),
    major: toPath(raw.major, false),
    minor: toPath(raw.minor, false),
  };
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Mantarin giremedigi yerler (bina ve su) beyaz, gerisi siyah. */
export function drawMask(map, w, h) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.scale(w / map.width, h / map.height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.fill(map.waterPolys);
  ctx.lineWidth = RIVER_W;
  ctx.stroke(map.waterLines);
  ctx.strokeStyle = "#000";
  ctx.lineWidth = BRIDGE_W;
  ctx.stroke(map.bridges);
  ctx.fill(map.buildings);
  return canvas;
}

/** Bina yogunlugu, 0..1. Dusuk cozunurlukte cizilip uc kutu bulanikligiyla yayiliyor. */
export function buildingDensity(map, w, h, radius) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.scale(w / map.width, h / map.height);
  ctx.fillStyle = "#fff";
  ctx.fill(map.buildings);
  const { data } = ctx.getImageData(0, 0, w, h);
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3] / 255;
  let b = new Float32Array(w * h);
  // Kayan pencere: maliyeti yaricaptan bagimsiz. ctx.filter Safari'de yok.
  const blur = (src, dst, n, count, step, stride) => {
    for (let k = 0; k < count; k++) {
      const o = k * stride;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += src[o + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = 0; i < n; i++) {
        dst[o + i * step] = sum / (2 * radius + 1);
        sum += src[o + Math.min(n - 1, i + radius + 1) * step] - src[o + Math.max(0, i - radius) * step];
      }
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    blur(a, b, w, h, 1, w);
    blur(b, a, h, w, w, 1);
  }
  let max = 0;
  for (const v of a) if (v > max) max = v;
  // Karekok: sehir merkezi disindaki seyrek yapilasma da hissedilsin.
  b = a.map((v) => Math.sqrt(v / (max || 1)));
  return b;
}

/**
 * Zemin haritasi, her gorunum degisiminde ekran cozunurlugunde bastan.
 * k: dunya birimi basina aygit pikseli; ox, oy: haritanin sol ust kosesi.
 */
export function drawBase(ctx, map, { k, ox, oy, roads }) {
  const { width: cw, height: ch } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COLORS.land;
  ctx.fillRect(0, 0, cw, ch);
  ctx.setTransform(k, 0, 0, k, ox, oy);
  // Sinirdan gecen yollar ve dereler veri disina da uzaniyor.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, map.width, map.height);
  ctx.clip();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Cizgi kalinligi dunya biriminde, ama hicbir yakinlikta kaybolmuyor.
  const lw = (world, minPx) => Math.max(world, minPx / k);

  ctx.fillStyle = COLORS.water;
  ctx.fill(map.waterPolys);
  ctx.strokeStyle = COLORS.waterEdge;
  ctx.lineWidth = lw(1, 1);
  ctx.stroke(map.waterPolys);
  ctx.strokeStyle = COLORS.water;
  ctx.lineWidth = lw(RIVER_W * 0.7, 1.5);
  ctx.stroke(map.waterLines);

  ctx.strokeStyle = COLORS.minor;
  ctx.lineWidth = lw(2, 0.75);
  ctx.stroke(map.minor);
  ctx.strokeStyle = COLORS.major;
  ctx.lineWidth = lw(3.4, 1);
  ctx.stroke(map.major);

  ctx.fillStyle = COLORS.building;
  ctx.fill(map.buildings);
  ctx.strokeStyle = COLORS.buildingEdge;
  ctx.lineWidth = lw(0.5, 0.6);
  ctx.stroke(map.buildings);

  if (roads) {
    ctx.strokeStyle = COLORS.roadMinor;
    ctx.lineWidth = lw(1.6, 0.8);
    ctx.stroke(map.minor);
    ctx.strokeStyle = COLORS.roadMajor;
    ctx.lineWidth = lw(3, 1.4);
    ctx.stroke(map.major);
  }

  // Veri dikdortgen kesiliyor; kenari sert bir cerceve gibi durmasin diye
  // zemin rengine sonuyor. Mantar katmani da ayni payda sonuyor (sim.js).
  const f = 90;
  const { width: w, height: h } = map;
  const clear = "rgba(7, 8, 11, 0)";
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, f, 0, 0, 0, f, h],
    [w, 0, w - f, 0, w - f, 0, f, h],
    [0, 0, 0, f, 0, 0, w, f],
    [0, h, 0, h - f, 0, h - f, w, f],
  ]) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, COLORS.land);
    g.addColorStop(1, clear);
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  }
  ctx.restore();
}
