import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  AXES,
  ESCAPE_OFFSET,
  ESCAPE_R,
  LEVER_DIST,
  MODULE,
  PIN_ORBIT,
  STONES,
  TEETH,
  angleTo,
  meshOffset,
} from "./movement";
import {
  arm,
  box,
  circle,
  coil,
  counterclockwise,
  cut,
  cylinder,
  disc,
  gear,
  join,
  outline,
  ratchet,
  revolve,
  ring,
  solid,
  windows,
} from "./shapes";
import { SPRING } from "./materials";

const D2R = Math.PI / 180;
export const DIAL_SPAN = 30.4;
export const SECONDS_RADIUS = 2.35;

const { center: C, balance: B, pallet: P, escape: E, fourth: F, third: T, barrel: G, minute: M } = AXES;
const onRim = (deg, r = 13.25) => ({
  x: r * Math.cos(deg * D2R),
  y: r * Math.sin(deg * D2R),
});

// Cember ve cam, donel kesitler [r, z]. Cemberin sirti yuvarlak: tek bir
// parlak cizgi yerine odanin butun isiklari ustunden geciyor.
const arc = (cx, cy, rx, ry, from, to, n) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (from + ((to - from) * i) / n) * D2R;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
const BEZEL = [
  [14.86, 2.6],
  [15.5, 2.6],
  ...arc(15.3, 3, 0.45, 0.72, -25, 150, 14),
  [14.86, 3.16],
  [14.86, 2.6],
];
const GLASS = [
  [14.92, 3.3],
  [14.92, 4.7],
  ...arc(14.32, 4.7, 0.6, 0.56, 8, 80, 8),
  // Kubbe: ortasi kenarindan bir milim kadar yuksek.
  ...Array.from({ length: 15 }, (_, i) => {
    const r = 14.3 * (1 - i / 14);
    return [r, 5.27 + 1.7 * (1 - (r / 14.3) ** 2)];
  }),
];

// Parcalarina ayrilinca her birimin eksen boyunca kaydigi yol, onden arkaya.
const SPREAD = {
  glass: 30.5,
  minuteHand: 27,
  hourHand: 23.5,
  secondHand: 20.5,
  dial: 17,
  hourWheel: 13.5,
  minuteWheel: 10.5,
  cock: 7.5,
  balance: 4.2,
  plate: 0,
  barrel: -6,
  escapement: -6,
  sapphire: -9.5,
  fourth: -13,
  center: -17,
  third: -21,
  bridges: -27,
};

// Parcalar gorunumundeki etiketler. radius: etiketin ciktigi kenar, birimin
// mili etrafinda; below: yatik dizilimde altta duranlar. Turlar movement.js'teki dis sayilarinin sonucu.
export const LABELS = [
  { id: "glass", unit: "glass", name: "Cam", note: "Kubbeli safir", at: C, radius: 13.2, z: 5.6 },
  { id: "minuteHand", unit: "minuteHand", name: "Yelkovan", note: "1 saatte 1 tur", at: C, radius: 0.78, z: 4.7 },
  { id: "hourHand", below: true, unit: "hourHand", name: "Akrep", note: "12 saatte 1 tur", at: C, radius: 0.95, z: 4 },
  { id: "dial", unit: "dial", name: "Kadran", note: "Mine kaplı halka", at: C, radius: 15.3, z: 3 },
  { id: "hourWheel", below: true, unit: "hourWheel", name: "Saat çarkı", note: "Akrebi taşır", at: C, radius: 1.85, z: 1.85 },
  { id: "balance", below: true, unit: "balance", name: "Balans", note: "Saniyede 5 vuruş", at: B, radius: 4.6, z: 0.4 },
  { id: "plate", unit: "plate", name: "Ana plaka", note: "Taşıyıcı gövde", at: C, radius: 14.3, z: 0.4 },
  { id: "barrel", unit: "barrel", name: "Zemberek kutusu", note: "8 saatte 1 tur", at: G, radius: 6.2, z: -1 },
  { id: "escape", below: true, unit: "escapement", name: "Eşapman çarkı", note: "6 saniyede 1 tur", at: E, radius: 2.4, z: -0.85 },
  { id: "fourth", below: true, unit: "fourth", name: "Saniye çarkı", note: "1 dakikada 1 tur", at: F, radius: 3.85, z: -1.65 },
  { id: "center", below: true, unit: "center", name: "Merkez çarkı", note: "1 saatte 1 tur", at: C, radius: 5.05, z: -2.45 },
  { id: "third", unit: "third", name: "Üçüncü çark", note: "7,5 dakikada 1 tur", at: T, radius: 4.2, z: -3.15 },
  { id: "bridges", below: true, unit: "bridges", name: "Köprüler", note: "Çarkları arkadan tutar", at: G, radius: 2.2, z: -4.4 },
];

// Kurulum ~250 ms suruyor; pause her birimden sonra ana thread'i birakiyor.
export async function buildParts(materials, pause) {
  const root = new THREE.Group();
  const units = {};
  const bags = new Map();

  function unit(name) {
    const group = new THREE.Group();
    group.name = name;
    root.add(group);
    units[name] = { group, spread: SPREAD[name] };
    return group;
  }
  // Mil: donen grup; icindeki geometri milin kendi merkezine gore.
  function axle(parent, at) {
    const group = new THREE.Group();
    group.position.set(at.x, at.y, 0);
    parent.add(group);
    return group;
  }
  // Ayni gruptaki ayni malzemeli parcalar tek cizime iniyor.
  function add(group, material, ...geometries) {
    if (!bags.has(group)) bags.set(group, new Map());
    const bag = bags.get(group);
    if (!bag.has(material)) bag.set(material, []);
    bag.get(material).push(...geometries);
  }

  // --- Tekrarlayan kucuk parcalar ---
  const holes = (spec) => {
    const r = spec.outer + 0.2;
    return outline(windows(spec), [-r, -r, r, r], 0.06).map((loop) => loop.reverse());
  };
  const wheel = (teeth, module, z0, z1, spec, offset = 0) =>
    solid([gear(teeth, module, { offset }), ...holes(spec)], z0, z1, 0.035);
  const pinion = (teeth, module, z0, z1, offset) =>
    solid([gear(teeth, module, { offset, pinion: true })], z0, z1, 0.03);
  const collet = (r, z0, z1) => cylinder(r, z0, z1, { bevel: 0.05 });

  // Yakut yatak ve cevresindeki altin yuva. face: 1 one, -1 arkaya bakiyor.
  function jewel(group, at, z, face, scale = 1, setting = true) {
    const lift = (pts) => pts.map(([r, h]) => [r * scale, z + face * h]);
    const orient = (pts) => (face > 0 ? lift(pts) : lift(pts).reverse());
    const o = { x: at.x, y: at.y };
    add(
      group,
      "ruby",
      revolve(
        orient([
          [0.44, -0.2], [0.44, 0.01], [0.425, 0.04], [0.39, 0.055], [0.33, 0.05],
          [0.27, 0.02], [0.2, -0.04], [0.14, -0.13], [0.12, -0.2],
        ]),
        { ...o, smooth: 0.7 },
      ),
    );
    if (setting) {
      add(
        group,
        "brass",
        revolve(orient([[0.6, -0.1], [0.6, 0.03], [0.57, 0.06], [0.47, 0.06], [0.44, 0.03], [0.44, -0.1]]), o),
      );
    }
  }

  const slot = outline(cut(disc(0, 0, 0.46), box(0, 0, 0.7, 0.065)), [-0.6, -0.6, 0.6, 0.6], 0.03);
  const slotTop = solid(slot, 0.1, 0.24, 0.035);
  const slotBase = cylinder(0.46, 0, 0.13, { bevel: 0 });
  function screw(group, at, z, face, turn) {
    for (const part of [slotTop, slotBase]) {
      const g = part.clone();
      g.rotateZ(turn);
      if (face < 0) g.rotateX(Math.PI);
      g.translate(at.x, at.y, z);
      add(group, "blued", g);
    }
  }
  const pillar = (group, at, z0, z1, r = 0.55) =>
    add(group, "steel", cylinder(r, z0, z1, { ...at, bevel: 0.06 }));

  const FULL = [-15.2, -15.2, 15.2, 15.2];

  // --- Ana plaka ---
  const plate = unit("plate");
  const plateRim = [onRim(74), onRim(-14), onRim(130), onRim(186)];
  add(
    plate,
    "plate",
    solid(
      outline(
        cut(
          join(
            0.95,
            ring(0, 0, 13.25, 1.12),
            ring(B.x, B.y, 5.5, 0.48),
            disc(G.x, G.y, 1.2),
            arm(G.x, G.y, plateRim[0].x, plateRim[0].y, 0.45, 0.75),
            arm(G.x, G.y, plateRim[1].x, plateRim[1].y, 0.45, 0.75),
            arm(G.x, G.y, 0, 0, 0.45, 0.6),
            disc(0, 0, 1.25),
            disc(T.x, T.y, 0.9),
            arm(T.x, T.y, 0, 0, 0.36, 0.5),
            arm(T.x, T.y, plateRim[2].x, plateRim[2].y, 0.4, 0.75),
            disc(F.x, F.y, 0.9),
            arm(F.x, F.y, plateRim[3].x, plateRim[3].y, 0.4, 0.75),
            arm(F.x, F.y, E.x, E.y, 0.32, 0.36),
            disc(E.x, E.y, 0.85),
            arm(0, 0, 0, -2, 0.5, 0.7),
          ),
          disc(B.x, B.y, 5.02),
        ),
        FULL,
        0.1,
      ),
      0,
      0.9,
      0.09,
    ),
  );
  jewel(plate, C, 0.9, 1);
  jewel(plate, T, 0.9, 1);
  jewel(plate, F, 0.9, 1);
  jewel(plate, E, 0.9, 1, 0.9);
  jewel(plate, G, 0.9, 1, 1.25);
  // Maymuncugun on yatagi: balansin arkasinda, halkadan uzanan ince kol.
  const shelf = { x: B.x + 5.45 * Math.cos(192 * D2R), y: B.y + 5.45 * Math.sin(192 * D2R) };
  add(
    plate,
    "bridge",
    solid(
      outline(
        join(0.4, disc(P.x, P.y, 0.5), arm(P.x, P.y, shelf.x, shelf.y, 0.2, 0.42)),
        [-7, -10, -1, -4],
        0.05,
      ),
      -0.44,
      -0.12,
      0.05,
    ),
    cylinder(0.3, -0.12, 0.05, { ...shelf, bevel: 0 }),
  );
  jewel(plate, P, -0.12, 1, 0.7, false);

  await pause();
  // --- Zemberek kutusu ---
  const barrel = axle(unit("barrel"), G);
  add(
    barrel,
    "barrel",
    wheel(TEETH.barrel, MODULE.barrel, -1.82, -1.5, { inner: 1.6, outer: 4.9, count: 6, width: 0.7 }),
    solid([circle(5.75, 120), circle(5.4, 120, 0, 0, true)], -1.5, -0.3, 0.05),
    solid(
      [circle(5.75, 120), ...holes({ inner: 1.5, outer: 5.05, count: 3, width: 1.1, round: 0.7, bend: 0.5 })],
      -0.42,
      -0.2,
      0.05,
    ),
  );
  add(barrel, "spring_", coil({ inner: 1.2, outer: 5.3, turns: 13, thickness: 0.07, z0: -1.45, z1: -0.5, segments: 780 }));
  add(barrel, "steel", cylinder(0.95, -1.95, -0.1), cylinder(0.14, -4.42, 0.88, { segments: 24 }), cylinder(0.4, -3.8, -0.02));

  await pause();
  // --- Merkez mili: yelkovani dogrudan tasiyor ---
  const centerWheel = axle(unit("center"), C);
  add(
    centerWheel,
    "brass",
    wheel(TEETH.center, MODULE.center, -2.55, -2.34, { inner: 1.15, outer: 4.25, count: 5, width: 0.42 }),
    collet(0.95, -2.68, -2.22),
  );
  add(
    centerWheel,
    "steel",
    pinion(
      TEETH.centerPinion,
      MODULE.barrel,
      -2.22,
      -1.25,
      meshOffset({ from: G, to: C, driverTeeth: TEETH.barrel, drivenTeeth: TEETH.centerPinion }),
    ),
    cylinder(0.24, -3.8, 4.6, { segments: 28 }),
    cylinder(0.11, -4.42, -3.7, { segments: 20 }),
  );

  await pause();
  // --- Ucuncu mil ---
  const thirdWheel = axle(unit("third"), T);
  add(
    thirdWheel,
    "brass",
    wheel(TEETH.third, MODULE.third, -3.25, -3.05, { inner: 1, outer: 3.45, count: 5, width: 0.36 }),
    collet(0.78, -3.36, -2.95),
  );
  add(
    thirdWheel,
    "steel",
    pinion(
      TEETH.thirdPinion,
      MODULE.center,
      -2.86,
      -2.05,
      meshOffset({ from: C, to: T, driverTeeth: TEETH.center, drivenTeeth: TEETH.thirdPinion }),
    ),
    cylinder(0.2, -3.8, -0.05, { segments: 24 }),
    cylinder(0.11, -4.42, 0.88, { segments: 20 }),
  );

  await pause();
  // --- Saniye mili ---
  const fourthWheel = axle(unit("fourth"), F);
  add(
    fourthWheel,
    "brass",
    wheel(TEETH.fourth, MODULE.fourth, -1.74, -1.55, { inner: 0.95, outer: 3.2, count: 5, width: 0.32 }),
    collet(0.72, -1.86, -1.45),
  );
  add(
    fourthWheel,
    "steel",
    pinion(
      TEETH.fourthPinion,
      MODULE.third,
      -3.5,
      -2.8,
      meshOffset({ from: T, to: F, driverTeeth: TEETH.third, drivenTeeth: TEETH.fourthPinion }),
    ),
    cylinder(0.18, -3.8, -0.05, { segments: 24 }),
    cylinder(0.1, -4.42, 3.4, { segments: 20 }),
  );

  await pause();
  // --- Kacis: esapman carki ve maymuncuk ---
  const escapement = unit("escapement");
  const escapeWheel = axle(escapement, E);
  add(
    escapeWheel,
    "wheel",
    solid(
      [
        ratchet(TEETH.escape, ESCAPE_R, ESCAPE_OFFSET),
        ...holes({ inner: 0.62, outer: 1.52, count: 5, width: 0.2, round: 0.15 }),
      ],
      -0.95,
      -0.77,
      0.025,
    ),
  );
  add(
    escapeWheel,
    "steel",
    pinion(
      TEETH.escapePinion,
      MODULE.fourth,
      -2.05,
      -1.25,
      meshOffset({ from: F, to: E, driverTeeth: TEETH.fourth, drivenTeeth: TEETH.escapePinion }),
    ),
    cylinder(0.14, -3.8, -0.05, { segments: 24 }),
    cylinder(0.09, -4.42, 0.88, { segments: 20 }),
    cylinder(0.4, -1.04, -0.68),
  );

  const lever = axle(escapement, P);
  const toBalance = angleTo(P, B);
  const along = (d, side = 0) => [
    d * Math.cos(toBalance) - side * Math.sin(toBalance),
    d * Math.sin(toBalance) + side * Math.cos(toBalance),
  ];
  const nearEscape = (deg, r) => [
    E.x - P.x + r * Math.cos(toBalance + deg * D2R),
    E.y - P.y + r * Math.sin(toBalance + deg * D2R),
  ];
  const fork = LEVER_DIST - PIN_ORBIT;
  add(
    lever,
    "steel",
    solid(
      outline(
        cut(
          join(
            0.22,
            disc(0, 0, 0.42),
            arm(0, 0, ...along(fork - 0.3), 0.22, 0.13),
            box(...along(fork - 0.08), 0.2, 0.4, toBalance, 0.08),
            arm(0, 0, ...nearEscape(-15, 3.08), 0.24, 0.2),
            arm(...nearEscape(-15, 3.08), ...nearEscape(-30, 3.12), 0.2, 0.3),
            arm(0, 0, ...nearEscape(15, 3.08), 0.24, 0.2),
            arm(...nearEscape(15, 3.08), ...nearEscape(30, 3.12), 0.2, 0.3),
          ),
          box(...along(fork + 0.13), 0.3, 0.135, toBalance),
        ),
        [-3, -3, 3, 3],
        0.035,
      ),
      -0.98,
      -0.73,
      0.03,
    ),
    cylinder(0.13, -1.7, -0.45, { segments: 20 }),
    cylinder(0.075, -1.93, -0.16, { segments: 16 }),
  );
  add(lever, "ruby", ...STONES.map((s) => solid([counterclockwise(s)], -1.07, -0.64, 0.02)));

  await pause();
  // --- Balans ---
  const balance = axle(unit("balance"), B);
  add(
    balance,
    "wheel",
    solid(
      [circle(4.4, 140), ...holes({ inner: 0.85, outer: 3.86, count: 3, width: 0.46, round: 0.35, bend: 0.32 })],
      0.18,
      0.66,
      0.07,
    ),
    collet(0.7, 0.05, 0.8),
  );
  for (let i = 0; i < 18; i++) {
    // Ayar vidalari kollarin ucunda seyrek.
    if (i % 6 === 0) continue;
    const g = cylinder(0.17, 4.36, 4.74, { segments: 18, bevel: 0.04 });
    g.rotateY(Math.PI / 2);
    g.rotateZ((i / 18) * Math.PI * 2);
    g.translate(0, 0, 0.42);
    add(balance, "brass", g);
  }
  const pinAt = {
    x: PIN_ORBIT * Math.cos(angleTo(B, P)),
    y: PIN_ORBIT * Math.sin(angleTo(B, P)),
  };
  add(
    balance,
    "steel",
    cylinder(0.8, -0.56, -0.42),
    cylinder(0.2, -1.6, 1.4, { segments: 24 }),
    cylinder(0.08, -1.93, 1.93, { segments: 16 }),
    cylinder(0.52, 0.95, 1.3),
  );
  add(balance, "ruby", cylinder(0.11, -1.06, -0.5, { ...pinAt, segments: 20, bevel: 0.02 }));

  await pause();
  // --- Balans koprusu: ondeki duz kol ---
  const cock = unit("cock");
  const feet = [
    { x: B.x - 5.55, y: B.y },
    { x: B.x + 5.55, y: B.y },
  ];
  add(
    cock,
    "bridge",
    solid(
      outline(
        join(
          0.7,
          disc(B.x, B.y, 0.95),
          arm(B.x, B.y, feet[0].x, feet[0].y, 0.34, 0.42),
          arm(B.x, B.y, feet[1].x, feet[1].y, 0.34, 0.42),
          disc(feet[0].x, feet[0].y, 0.72),
          disc(feet[1].x, feet[1].y, 0.72),
        ),
        [-6.6, -8.6, 6.6, -6.2],
        0.06,
      ),
      1.6,
      1.98,
      0.08,
    ),
  );
  feet.forEach((f, i) => {
    pillar(cock, f, 0.9, 1.6, 0.5);
    screw(cock, f, 1.98, 1, 0.5 + i * 1.3);
  });
  jewel(cock, B, 1.98, 1);
  const stud = solid([[[-0.16, -0.2], [0.16, -0.2], [0.16, 0.2], [-0.16, 0.2]]], 0.88, 1.62, 0.03);
  stud.translate(B.x + SPRING.outer, B.y, 0);
  add(cock, "steel", stud);

  await pause();
  // --- Safir kopru: maymuncuk ve balansin arka yatagi ---
  const sapphire = unit("sapphire");
  const sapphireFeet = [onRim(237), onRim(303)];
  add(
    sapphire,
    "sapphire",
    solid(
      outline(
        join(
          0.9,
          disc(P.x, P.y, 0.85),
          disc(B.x, B.y, 0.95),
          arm(P.x, P.y, B.x, B.y, 0.4),
          arm(P.x, P.y, sapphireFeet[0].x, sapphireFeet[0].y, 0.45, 0.8),
          arm(B.x, B.y, sapphireFeet[1].x, sapphireFeet[1].y, 0.45, 0.8),
        ),
        [-9, -13, 9, -4],
        0.08,
      ),
      -2,
      -1.66,
      0.07,
    ),
  );
  sapphireFeet.forEach((f, i) => {
    pillar(sapphire, f, -1.66, -0.02, 0.5);
    screw(sapphire, f, -2, -1, 0.9 + i);
  });
  // Yuvasiz ve kucuk: balans piminin catala girisi arkadan gorunsun.
  jewel(sapphire, P, -2, -1, 0.6, false);
  jewel(sapphire, B, -2, -1, 0.6, false);

  await pause();
  // --- Arka kopruler ---
  const bridges = unit("bridges");
  const barrelFeet = [onRim(64), onRim(-13)];
  const trainFeet = [onRim(133), onRim(206)];
  add(
    bridges,
    "bridge",
    solid(
      [
        ...outline(
          join(
            1.6,
            disc(G.x, G.y, 2.1),
            disc(0, 0, 1.15),
            arm(G.x, G.y, 0, 0, 0.95, 0.75),
            arm(G.x, G.y, barrelFeet[0].x, barrelFeet[0].y, 0.95, 0.9),
            arm(G.x, G.y, barrelFeet[1].x, barrelFeet[1].y, 0.95, 0.9),
          ),
          [-2, -5, 15, 14],
          0.1,
        ),
        ...outline(
          join(
            1.2,
            disc(T.x, T.y, 1.05),
            disc(F.x, F.y, 1.05),
            disc(E.x, E.y, 0.85),
            arm(T.x, T.y, trainFeet[0].x, trainFeet[0].y, 0.7, 0.9),
            arm(T.x, T.y, F.x, F.y, 0.55),
            arm(F.x, F.y, E.x, E.y, 0.5, 0.42),
            arm(F.x, F.y, trainFeet[1].x, trainFeet[1].y, 0.6, 0.9),
          ),
          [-14.5, -8, -2, 12],
          0.1,
        ),
      ],
      -4.46,
      -3.84,
      0.1,
    ),
  );
  [...barrelFeet, ...trainFeet].forEach((f, i) => {
    pillar(bridges, f, -3.84, -0.02, 0.62);
    screw(bridges, f, -4.46, -1, 0.4 + i * 1.1);
  });
  jewel(bridges, C, -4.46, -1);
  jewel(bridges, T, -4.46, -1);
  jewel(bridges, F, -4.46, -1);
  jewel(bridges, E, -4.46, -1, 0.9);
  jewel(bridges, G, -4.46, -1, 1.25);

  await pause();
  // --- Kadran arkasi carklari: yelkovandan akrebe 12'ye 1 ---
  const minuteUnit = unit("minuteWheel");
  const cannon = axle(minuteUnit, C);
  add(
    cannon,
    "steel",
    solid([gear(TEETH.cannon, MODULE.motion, { pinion: true })], 1.12, 1.5, 0.025),
    cylinder(0.34, 1.1, 4.58, { segments: 32 }),
  );
  const minuteWheel = axle(minuteUnit, M);
  add(
    minuteWheel,
    "brass",
    wheel(
      TEETH.minute,
      MODULE.motion,
      1.2,
      1.36,
      { inner: 0.62, outer: 1.32, count: 4, width: 0.2, round: 0.15 },
      meshOffset({ from: C, to: M, driverTeeth: TEETH.cannon, drivenTeeth: TEETH.minute }),
    ),
  );
  add(
    minuteWheel,
    "steel",
    solid([gear(TEETH.minutePinion, MODULE.motion, { pinion: true })], 1.36, 2.05, 0.025),
    cylinder(0.12, 0.88, 2.15, { segments: 20 }),
  );

  const hourWheel = axle(unit("hourWheel"), C);
  add(
    hourWheel,
    "brass",
    wheel(
      TEETH.hour,
      MODULE.motion,
      1.72,
      1.9,
      { inner: 0.72, outer: 1.42, count: 4, width: 0.22, round: 0.15 },
      meshOffset({ from: M, to: C, driverTeeth: TEETH.minutePinion, drivenTeeth: TEETH.hour }),
    ),
    collet(0.6, 1.62, 2.1),
  );
  add(hourWheel, "steel", cylinder(0.46, 1.9, 3.92, { segments: 36 }));

  await pause();
  // --- Kadran ---
  const dial = unit("dial");
  const dialBody = solid(
    outline(
      join(
        0.35,
        ring(0, 0, 13.35, 1.6),
        ring(F.x, F.y, SECONDS_RADIUS, 0.36),
        arm(F.x - SECONDS_RADIUS, F.y, -12.2, F.y, 0.13),
        arm(F.x, F.y + SECONDS_RADIUS, F.x - 3.9, F.y + SECONDS_RADIUS + 5.6, 0.11),
        arm(F.x, F.y - SECONDS_RADIUS, F.x - 3.3, F.y - SECONDS_RADIUS - 5.6, 0.11),
      ),
      FULL,
      0.1,
    ),
    2.9,
    3.16,
    0.07,
  );
  const dialPos = dialBody.getAttribute("position");
  const uv = new Float32Array(dialPos.count * 2);
  for (let i = 0; i < dialPos.count; i++) {
    uv[i * 2] = dialPos.getX(i) / DIAL_SPAN + 0.5;
    uv[i * 2 + 1] = dialPos.getY(i) / DIAL_SPAN + 0.5;
  }
  dialBody.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  add(dial, "dial", dialBody);
  add(
    dial,
    "bezel",
    revolve(BEZEL, { segments: 200, smooth: 0.8 }),
  );
  // Bes dakikada bir oturtma isaret: cilali, sirti olan kucuk celik cubuklar.
  for (let i = 0; i < 12; i++) {
    const wide = i % 3 === 0 ? 0.19 : 0.13;
    const bar = solid([[[-wide, 11.9], [wide, 11.9], [wide, 12.62], [-wide, 12.62]]], 2.95, 3.42, wide * 0.94);
    bar.rotateZ((i / 12) * Math.PI * 2);
    add(dial, "marker", bar);
  }
  for (const deg of [42, 138, 222, 318]) pillar(dial, onRim(deg), 0.9, 2.9, 0.26);

  await pause();
  // --- Cam ---
  add(unit("glass"), "glass", revolve(GLASS, { segments: 200, smooth: 0.8 }));

  await pause();
  // --- Ibreler: Breguet kesimi, ucta ay gibi oyuk ---
  const minuteHand = axle(unit("minuteHand"), C);
  add(
    minuteHand,
    "hand",
    solid(
      outline(
        cut(
          join(
            0.16,
            disc(0, 0, 0.78),
            arm(0, 0, 0, 8.2, 0.3, 0.2),
            disc(0, 8.6, 0.74),
            arm(0, 9, 0, 11.95, 0.24, 0.03),
            arm(0, 0, 0, -2.3, 0.26, 0.36),
          ),
          disc(0, 8.72, 0.42),
        ),
        [-1.2, -3, 1.2, 12.3],
        0.04,
      ),
      4.6,
      4.82,
      0.07,
    ),
  );
  add(minuteHand, "bezel", cylinder(0.42, 4.8, 5, { bevel: 0.07 }));

  const hourHand = axle(unit("hourHand"), C);
  add(
    hourHand,
    "hand",
    solid(
      outline(
        cut(
          join(
            0.18,
            disc(0, 0, 0.95),
            arm(0, 0, 0, 5, 0.36, 0.26),
            disc(0, 5.4, 1),
            arm(0, 6, 0, 8.7, 0.34, 0.03),
          ),
          disc(0, 5.56, 0.58),
        ),
        [-1.4, -1.3, 1.4, 9],
        0.04,
      ),
      3.9,
      4.14,
      0.08,
    ),
  );

  const secondHand = axle(unit("secondHand"), F);
  add(
    secondHand,
    "hand",
    solid(
      outline(
        join(0.08, disc(0, 0, 0.24), arm(0, 0, 0, 2.35, 0.08, 0.035), arm(0, 0, 0, -0.95, 0.08, 0.14)),
        [-0.5, -1.3, 0.5, 2.6],
        0.025,
      ),
      3.36,
      3.48,
      0.03,
    ),
  );

  await pause();
  // --- Kil yay ---
  const spring = springMesh(materials.spring);
  spring.position.set(B.x, B.y, 0);
  spring.userData.layer = 1.1;
  units.balance.group.add(spring);

  for (const part of [slotTop, slotBase]) part.dispose();
  const geometries = [spring.geometry];
  for (const [group, bag] of bags) {
    await pause();
    for (const [key, list] of bag) {
      // "spring_": zemberek, kutunun icindeki duz celik serit.
      const material = key === "spring_" ? materials.steel : materials[key];
      const geometry = list.length > 1 ? mergeGeometries(list) : list[0];
      if (list.length > 1) for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(geometry, material);
      const clear = key === "sapphire" || key === "glass";
      mesh.castShadow = !clear;
      mesh.receiveShadow = !clear;
      if (clear) mesh.renderOrder = key === "glass" ? 3 : 2;
      // Cizim sirasi icin parcanin saat eksenindeki yeri (bkz. scene.js).
      geometry.computeBoundingBox();
      mesh.userData.layer = (geometry.boundingBox.min.z + geometry.boundingBox.max.z) / 2;
      group.add(mesh);
      geometries.push(geometry);
    }
  }

  return {
    root,
    units,
    rotors: {
      hour: [hourHand, hourWheel],
      center: [minuteHand, cannon, centerWheel],
      fourth: [secondHand, fourthWheel],
      third: [thirdWheel],
      barrel: [barrel],
      minute: [minuteWheel],
      escape: [escapeWheel],
    },
    lever,
    balance,
    dispose() {
      for (const g of geometries) g.dispose();
    },
  };
}

// Kil yayin seridi: konumu golgelendirici hesapliyor. aRibbon: yay boyunca
// oran, seridin eni, yukseklik, normalin radyal yonu.
function springMesh(material) {
  const segments = 900;
  const h = 0.028;
  const z0 = 0.98;
  const z1 = 1.24;
  const faces = [
    [[h, z0], [h, z1], 1, 0],
    [[-h, z1], [-h, z0], -1, 0],
    [[h, z1], [-h, z1], 0, 1],
    [[-h, z0], [h, z0], 0, -1],
  ];
  const ribbon = [];
  const normal = [];
  const index = [];
  for (const [a, b, radial, up] of faces) {
    const base = ribbon.length / 4;
    for (let i = 0; i <= segments; i++) {
      for (const [w, z] of [a, b]) {
        ribbon.push(i / segments, w, z, radial);
        normal.push(0, 0, up);
      }
      if (i < segments) {
        const k = base + i * 2;
        index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((ribbon.length / 4) * 3), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("aRibbon", new THREE.Float32BufferAttribute(ribbon, 4));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}
