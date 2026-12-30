// Dort gorunum. yaw ve pitch saatin durusu, focus ekranin ortasina gelen
// nokta (saatin kendi ekseninde), half o noktanin cevresinde gorunmesi
// gereken yari en ve yari boy, explode parcalarin acilmasi, speed zamanin
// akisi. portrait dar ve uzun ekranda degisenler.
export const SLOWDOWN = 30;

export const VIEWS = {
  saat: {
    label: "Saat",
    yaw: -0.3,
    pitch: -0.17,
    focus: [0, 0, 1],
    half: [16, 16.9],
    explode: 0,
    speed: 1,
  },
  mekanizma: {
    label: "Mekanizma",
    yaw: Math.PI - 0.42,
    pitch: -0.2,
    focus: [0, 0, -2],
    half: [16, 16.9],
    explode: 0,
    speed: 1,
  },
  parcalar: {
    label: "Parçalar",
    yaw: -0.98,
    pitch: -0.2,
    focus: [0, 0, 4.4],
    half: [40.5, 34],
    explode: 1,
    speed: 1,
    portrait: { yaw: 0.05, pitch: -1, half: [27.4, 37], focus: [9, 0, 1.6] },
  },
  esapman: {
    label: "Eşapman",
    yaw: Math.PI + 0.32,
    pitch: -0.24,
    focus: [-3, -6.3, -0.9],
    half: [6.2, 5.3],
    explode: 0,
    speed: 1 / SLOWDOWN,
  },
};

export const VIEW_IDS = Object.keys(VIEWS);
