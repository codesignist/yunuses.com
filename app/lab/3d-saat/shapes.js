import * as THREE from "three";

// Parcalarin sekilleri. Hazir model yok: plakalar ve kopruler uzaklik
// fonksiyonlariyla tanimlaniyor (yumusak birlesim, koselerdeki yuvarlamayi
// kendiliginden veriyor), siniri cikarilip pahli kalinlik kazaniyor.

const TAU = Math.PI * 2;

// --- Uzaklik fonksiyonlari: iceride negatif ---
export const disc = (x, y, r) => (px, py) => Math.hypot(px - x, py - y) - r;
export const ring = (x, y, r, half) => (px, py) => Math.abs(Math.hypot(px - x, py - y) - r) - half;

// Iki ucu farkli kalinlikta kol.
export function arm(ax, ay, bx, by, ra, rb = ra) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  return (px, py) => {
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t) - (ra + (rb - ra) * t);
  };
}

export function box(x, y, hx, hy, angle = 0, round = 0) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return (px, py) => {
    const lx = Math.abs((px - x) * c + (py - y) * s) - hx + round;
    const ly = Math.abs(-(px - x) * s + (py - y) * c) - hy + round;
    return Math.hypot(Math.max(lx, 0), Math.max(ly, 0)) + Math.min(Math.max(lx, ly), 0) - round;
  };
}

const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};
export const join =
  (k, ...fs) =>
  (x, y) => {
    let d = fs[0](x, y);
    for (let i = 1; i < fs.length; i++) d = smin(d, fs[i](x, y), k);
    return d;
  };
export const cut =
  (f, ...holes) =>
  (x, y) => {
    let d = f(x, y);
    for (const h of holes) d = Math.max(d, -h(x, y));
    return d;
  };

// Kollu carkin pencereleri: iki yaricap arasindan kollar cikarilinca kalan
// bosluklar, koseleri yuvarlak. bend kollari kavislendiriyor.
export function windows({ inner, outer, count, width, round = 0.3, bend = 0 }) {
  return (x, y) => {
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x) + (bend * (r - inner)) / (outer - inner);
    const half = Math.PI / count;
    const local = ((((a + half) % (2 * half)) + 2 * half) % (2 * half)) - half;
    const spoke = width / 2 - Math.abs(Math.sin(local)) * r;
    return -smin(-Math.max(r - outer, inner - r), -spoke, round);
  };
}

// --- Sinir cikarma: marching squares ---
// Her hucrede ic kisim solda kalacak yonde ilerliyor; dis sinirlar saat
// yonunun tersine, delikler saat yonunde cikiyor.
const SEGMENTS = {
  1: ["b", "l"], 2: ["r", "b"], 3: ["r", "l"], 4: ["t", "r"],
  5: ["b", "l", "t", "r"], 6: ["t", "b"], 7: ["t", "l"], 8: ["l", "t"],
  9: ["b", "t"], 10: ["r", "b", "l", "t"], 11: ["r", "t"], 12: ["l", "r"],
  13: ["b", "r"], 14: ["l", "b"],
};

export function outline(f, bounds, step = 0.08) {
  const [x0, y0, x1, y1] = bounds;
  const nx = Math.ceil((x1 - x0) / step) + 1;
  const ny = Math.ceil((y1 - y0) / step) + 1;
  const v = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) v[j * nx + i] = f(x0 + i * step, y0 + j * step) || 1e-9;
  }
  const next = new Map();
  const point = new Map();
  const edge = (i, j, side) => {
    const horizontal = side === "b" || side === "t";
    const ei = side === "r" ? i + 1 : i;
    const ej = side === "t" ? j + 1 : j;
    const id = (ej * nx + ei) * 2 + (horizontal ? 0 : 1);
    if (!point.has(id)) {
      const a = v[ej * nx + ei];
      const b = horizontal ? v[ej * nx + ei + 1] : v[(ej + 1) * nx + ei];
      const t = a / (a - b);
      point.set(id, [
        x0 + (ei + (horizontal ? t : 0)) * step,
        y0 + (ej + (horizontal ? 0 : t)) * step,
      ]);
    }
    return id;
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const code =
        (v[j * nx + i] < 0 ? 1 : 0) |
        (v[j * nx + i + 1] < 0 ? 2 : 0) |
        (v[(j + 1) * nx + i + 1] < 0 ? 4 : 0) |
        (v[(j + 1) * nx + i] < 0 ? 8 : 0);
      const seg = SEGMENTS[code];
      if (!seg) continue;
      for (let s = 0; s < seg.length; s += 2) next.set(edge(i, j, seg[s]), edge(i, j, seg[s + 1]));
    }
  }
  const loops = [];
  while (next.size) {
    const [start] = next.keys();
    const loop = [];
    let id = start;
    while (next.has(id)) {
      loop.push(point.get(id));
      const to = next.get(id);
      next.delete(id);
      id = to;
    }
    const thin = simplify(loop, step * 0.035);
    if (thin.length > 2) loops.push(thin);
  }
  return loops;
}

// Douglas-Peucker: duz kenarda nokta birakmiyor.
function simplify(loop, tolerance) {
  const n = loop.length;
  if (n < 8) return loop;
  const keep = new Uint8Array(n + 1);
  const at = (i) => loop[i % n];
  const mid = n >> 1;
  keep[0] = keep[mid] = keep[n] = 1;
  const stack = [[0, mid], [mid, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = at(a);
    const [bx, by] = at(b);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = tolerance;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = at(i);
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index > 0) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return loop.filter((_, i) => keep[i]);
}

export function circle(r, segments = 64, x = 0, y = 0, hole = false) {
  const out = [];
  for (let i = 0; i < segments; i++) {
    const a = ((hole ? -i : i) / segments) * TAU;
    out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
  }
  return out;
}

// --- Dis profilleri ---
// Saat carki disi: duz yanlar, sivri kemer uc. Pinyon yapragi daha ince,
// ucu yuvarlak.
export function gear(teeth, module, { offset = 0, pinion = false } = {}) {
  const rp = (teeth * module) / 2;
  const p = TAU / teeth;
  const profile = pinion
    ? [[0.17, -1.3], [0.185, 0], [0.16, 0.42], [0.09, 0.68], [0, 0.76]]
    : [[0.26, -1.3], [0.235, 0], [0.19, 0.42], [0.105, 0.82], [0, 1.05]];
  const out = [];
  for (let k = 0; k < teeth; k++) {
    const a = offset + k * p;
    for (const [w, h] of profile) {
      const r = rp + h * module;
      out.push([r * Math.cos(a - w * p), r * Math.sin(a - w * p)]);
    }
    for (let i = profile.length - 2; i >= 0; i--) {
      const [w, h] = profile[i];
      const r = rp + h * module;
      out.push([r * Math.cos(a + w * p), r * Math.sin(a + w * p)]);
    }
  }
  return out;
}

// Kacis carkinin disi donus yonunde one egik; tasa yalniz ucuyla degiyor.
export function ratchet(teeth, r, offset) {
  const profile = [
    [-15, 0.765], [-11, 0.785], [-7.4, 0.83], [-4.6, 0.905], [-2.6, 0.985], [-1.4, 1],
    [0, 1], [-1.5, 0.9], [-2.4, 0.81], [-1.2, 0.77], [3, 0.755],
  ];
  const out = [];
  for (let k = 0; k < teeth; k++) {
    for (const [deg, h] of profile) {
      const a = offset + (k * TAU) / teeth + (deg * Math.PI) / 180;
      out.push([r * h * Math.cos(a), r * h * Math.sin(a)]);
    }
  }
  return out;
}

// --- Kalinlik ---
const areaOf = (loop) => {
  let a = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    a += loop[j][0] * loop[i][1] - loop[i][0] * loop[j][1];
  }
  return a / 2;
};

export const counterclockwise = (loop) => (areaOf(loop) < 0 ? [...loop].reverse() : loop);

function contains(loop, [x, y]) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

class Builder {
  positions = [];
  normals = [];
  tri(a, b, c, na, nb, nc) {
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.normals.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
  }
  quad(a, b, c, d, na, nb, nc, nd) {
    this.tri(a, b, c, na, nb, nc);
    this.tri(a, c, d, na, nc, nd);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    return g;
  }
}

// Sinirlari z0..z1 arasina uzatir. Kenarlar 45 derece pahli: saatcilikte
// kopruleri ayirt ettiren parlak ince cizgi bu pah. Yuzeyler ayri
// normallerle, yumusak donen kenarlarda komsu normaller ortalanarak.
const CREASE = Math.cos((38 * Math.PI) / 180);

export function solid(loops, z0, z1, bevel = 0.06) {
  const out = new Builder();
  const rings = loops.map((loop) => {
    const n = loop.length;
    const edges = loop.map((p, i) => {
      const q = loop[(i + 1) % n];
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy) || 1;
      return [dy / len, -dx / len];
    });
    return loop.map((p, i) => {
      const a = edges[(i + n - 1) % n];
      const b = edges[i];
      const dot = a[0] * b[0] + a[1] * b[1];
      const mx = a[0] + b[0];
      const my = a[1] + b[1];
      const len = Math.hypot(mx, my) || 1;
      const reach = bevel / Math.max(0.5, len / 2);
      const m = [mx / len, my / len];
      const smooth = dot > CREASE;
      return {
        p,
        inset: [p[0] - m[0] * reach, p[1] - m[1] * reach],
        before: smooth ? m : a,
        after: smooth ? m : b,
      };
    });
  });

  const H = Math.SQRT1_2;
  for (const pts of rings) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const na = a.after;
      const nb = b.before;
      const wall = [[...na, 0], [...nb, 0]];
      const up = [[na[0] * H, na[1] * H, H], [nb[0] * H, nb[1] * H, H]];
      const down = [[na[0] * H, na[1] * H, -H], [nb[0] * H, nb[1] * H, -H]];
      out.quad(
        [...a.p, z0 + bevel], [...b.p, z0 + bevel], [...b.p, z1 - bevel], [...a.p, z1 - bevel],
        wall[0], wall[1], wall[1], wall[0],
      );
      if (bevel > 0) {
        out.quad(
          [...a.p, z1 - bevel], [...b.p, z1 - bevel], [...b.inset, z1], [...a.inset, z1],
          up[0], up[1], up[1], up[0],
        );
        out.quad(
          [...a.inset, z0], [...b.inset, z0], [...b.p, z0 + bevel], [...a.p, z0 + bevel],
          down[0], down[1], down[1], down[0],
        );
      }
    }
  }

  const outers = [];
  const holes = [];
  loops.forEach((loop, i) => (areaOf(loop) > 0 ? outers : holes).push(i));
  const UP = [0, 0, 1];
  const DOWN = [0, 0, -1];
  for (const o of outers) {
    const mine = holes.filter((h) => contains(loops[o], loops[h][0]));
    const sets = [o, ...mine].map((i) => rings[i].map((v) => new THREE.Vector2(...v.inset)));
    const all = sets.flat();
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(sets[0], sets.slice(1))) {
      const a = all[i];
      let b = all[j];
      let c = all[k];
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) [b, c] = [c, b];
      out.tri([a.x, a.y, z1], [b.x, b.y, z1], [c.x, c.y, z1], UP, UP, UP);
      out.tri([a.x, a.y, z0], [c.x, c.y, z0], [b.x, b.y, z0], DOWN, DOWN, DOWN);
    }
  }
  return out.build();
}

export const cylinder = (r, z0, z1, { bevel = 0.04, segments = 40, x = 0, y = 0 } = {}) =>
  solid([circle(r, segments, x, y)], z0, z1, bevel);

// z ekseni etrafinda donel yuzey; profil [r, z] noktalari, disaridan
// bakinca asagidan yukari. Her parca ayri normalle, keskin kenarli; smooth
// verilirse o acidan (cos) yumusak donen komsular birlesiyor.
export function revolve(profile, { segments = 40, x = 0, y = 0, smooth = 1 } = {}) {
  const out = new Builder();
  const faces = profile.slice(1).map(([r1, z1], i) => {
    const [r0, z0] = profile[i];
    const len = Math.hypot(r1 - r0, z1 - z0) || 1;
    return [(z1 - z0) / len, (r0 - r1) / len];
  });
  // Yuzun bir ucundaki normal: komsusu yeterince yakinsa ortalamasi.
  const blend = (own, other) => {
    if (!other || own[0] * other[0] + own[1] * other[1] < smooth) return own;
    const len = Math.hypot(own[0] + other[0], own[1] + other[1]);
    return [(own[0] + other[0]) / len, (own[1] + other[1]) / len];
  };
  faces.forEach((face, i) => {
    const [r0, z0] = profile[i];
    const [r1, z1] = profile[i + 1];
    const start = blend(face, faces[i - 1]);
    const end = blend(face, faces[i + 1]);
    for (let k = 0; k < segments; k++) {
      const a = (k / segments) * TAU;
      const b = ((k + 1) / segments) * TAU;
      const at = (r, z, t) => [x + r * Math.cos(t), y + r * Math.sin(t), z];
      const n = ([nr, nz], t) => [nr * Math.cos(t), nr * Math.sin(t), nz];
      out.quad(
        at(r0, z0, a), at(r0, z0, b), at(r1, z1, b), at(r1, z1, a),
        n(start, a), n(start, b), n(end, b), n(end, a),
      );
    }
  });
  return out.build();
}

// Duz sarmal yay: ic uctan dis uca ince bir serit.
export function coil({ inner, outer, turns, thickness, z0, z1, segments }) {
  const out = new Builder();
  const at = (i) => {
    const s = i / segments;
    const a = turns * TAU * s;
    return { a, r: inner + (outer - inner) * s, c: Math.cos(a), s: Math.sin(a) };
  };
  for (let i = 0; i < segments; i++) {
    const p = at(i);
    const q = at(i + 1);
    const h = thickness / 2;
    const pt = (o, d, z) => [(o.r + d) * o.c, (o.r + d) * o.s, z];
    const np = [p.c, p.s, 0];
    const nq = [q.c, q.s, 0];
    const ip = [-p.c, -p.s, 0];
    const iq = [-q.c, -q.s, 0];
    const UP = [0, 0, 1];
    const DOWN = [0, 0, -1];
    out.quad(pt(p, h, z0), pt(q, h, z0), pt(q, h, z1), pt(p, h, z1), np, nq, nq, np);
    out.quad(pt(q, -h, z0), pt(p, -h, z0), pt(p, -h, z1), pt(q, -h, z1), iq, ip, ip, iq);
    out.quad(pt(p, -h, z1), pt(p, h, z1), pt(q, h, z1), pt(q, -h, z1), UP, UP, UP, UP);
    out.quad(pt(q, -h, z0), pt(q, h, z0), pt(p, h, z0), pt(p, -h, z0), DOWN, DOWN, DOWN, DOWN);
  }
  return out.build();
}
