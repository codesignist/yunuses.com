// Physarum haritasının sıkıştırılmış biçimi. OSM'den gelen lon/lat çiftleri 880 KB
// tutuyordu; sahnenin kendi birimine çevrilip farkları tam sayı olarak
// yazılınca dörtte birine iniyor. Çözen taraf: app/lab/physarum/map.js.

// Dünya birimi: harita 2160 x 3120, bir birim yaklaşık 2,5 metre. Sayılar
// çeyrek birim, yani 60 cm hassasiyetinde.
export const WORLD_W = 2160;
export const WORLD_H = 3120;
const Q = 4;

export function encodeMap({ bbox, source, settlements, buildings, waterPolys, waterLines, roads, bridges }) {
  const [w, s, e, n] = bbox;
  const toX = (lon) => Math.round(((lon - w) / (e - w)) * WORLD_W * Q);
  const toY = (lat) => Math.round(((n - lat) / (n - s)) * WORLD_H * Q);

  // [x0, y0, dx1, dy1, ...]; aynı noktaya düşen ardışık köşeler atılıyor.
  function path(points, min) {
    const out = [];
    let px = 0;
    let py = 0;
    for (const [lon, lat] of points) {
      const x = toX(lon);
      const y = toY(lat);
      if (out.length && x === px && y === py) continue;
      out.push(x - px, y - py);
      px = x;
      py = y;
    }
    return out.length >= min * 2 ? out : null;
  }
  const paths = (list, min) => list.map((p) => path(p, min)).filter(Boolean);
  const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

  return {
    source,
    size: [WORLD_W, WORLD_H],
    q: Q,
    places: settlements.map((p) => [p.name, toX(p.lon), toY(p.lat), p.w]),
    buildings: paths(buildings.map(pairs), 3),
    waterPolys: paths(waterPolys, 3),
    waterLines: paths(waterLines, 2),
    bridges: paths(bridges, 2),
    major: paths(roads.major, 2),
    minor: paths([...roads.residential, ...roads.service], 2),
  };
}
