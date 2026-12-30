import * as THREE from "three";

// Parcalarin birbirini yansitmasi. Ortam dokusu yalniz odayi biliyor; kadranda
// ibreyi, plakada carklari gostermek icin sahne, yuzeyin arkasina aynalanmis
// bir kameradan bir kez daha ciziliyor. Saatin butun duz yuzeyleri ayni yone
// baktigi icin uc ayna yetiyor: kadran, plakanin onu ve arkasi.
//
// unit: aynanin parcasi, z: yuzeyin yuksekligi, face: baktigi yon, shows: o
// yuzeyin onunde duran parcalar.
const MIRRORS = {
  dial: { unit: "dial", z: 3.16, face: 1, shows: ["minuteHand", "hourHand", "secondHand", "dial"] },
  front: {
    unit: "plate",
    z: 0.9,
    face: 1,
    shows: ["minuteHand", "hourHand", "secondHand", "dial", "hourWheel", "minuteWheel", "cock", "balance"],
  },
  back: {
    unit: "plate",
    z: 0,
    face: -1,
    shows: ["barrel", "center", "third", "fourth", "escapement", "bridges", "sapphire", "balance"],
  },
};
// Goruntunun eni en fazla bu kadar; yansima zaten bulanik okunuyor.
const MAX_WIDTH = 900;

// Malzemelerin okudugu uniform'lar: goruntu ve aynanin acik olup olmadigi.
export function mirrorUniforms() {
  return Object.fromEntries(
    Object.keys(MIRRORS).map((id) => [id, { map: { value: null }, on: { value: 0 } }]),
  );
}

export function createMirrors({ renderer, scene, root, units, uniforms, stand }) {
  const camera = new THREE.PerspectiveCamera();
  camera.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = false;

  // Aynada gorunenler sade malzemeyle ciziliyor: hepsi tek golgelendirici,
  // bulanik bir yansimada farki gorunmuyor.
  const swaps = [];
  const mirrors = Object.entries(MIRRORS).map(([id, m], i) => {
    const layer = i + 1;
    for (const name of m.shows) {
      units[name].group.traverse((o) => {
        const simple = o.isMesh && stand.get(o.material);
        if (!simple) return;
        o.layers.enable(layer);
        if (!swaps.some((s) => s.mesh === o)) swaps.push({ mesh: o, own: o.material, simple });
      });
    }
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      samples: 0,
    });
    uniforms[id].map.value = target.texture;
    return { ...m, layer, target, on: uniforms[id].on };
  });

  const swap = (which) => {
    for (const s of swaps) s.mesh.material = s[which];
  };

  const normal = new THREE.Vector3();
  const point = new THREE.Vector3();
  const toCamera = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const reflection = new THREE.Matrix4();
  const flip = new THREE.Matrix4().makeScale(-1, 1, 1);

  // Kamerayi duzleme gore aynalar. x de cevriliyor ki donus sag elli kalsin:
  // yuzeydeki nokta, aynada ekranin yatay simetrigine dusuyor.
  function aim(source) {
    const { x, y, z } = normal;
    const d = -normal.dot(point);
    reflection.set(
      1 - 2 * x * x, -2 * x * y, -2 * x * z, -2 * x * d,
      -2 * x * y, 1 - 2 * y * y, -2 * y * z, -2 * y * d,
      -2 * x * z, -2 * y * z, 1 - 2 * z * z, -2 * z * d,
      0, 0, 0, 1,
    );
    camera.matrixWorld.multiplyMatrices(reflection, source.matrixWorld).multiply(flip);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.copy(source.projectionMatrix);

    // Yakin duzlem aynanin kendisi: arkasinda kalan parcalar girmesin
    // (Lengyel, Oblique View Frustum).
    plane.setFromNormalAndCoplanarPoint(normal, point).applyMatrix4(camera.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = camera.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  return {
    setSize(w, h) {
      const scale = Math.min(0.5, MAX_WIDTH / w);
      for (const m of mirrors) m.target.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    },
    // Aynalar kendi golgelendiricisini kullaniyor; ilk karede derlenip
    // acilisi takmasin.
    compile(source) {
      renderer.setRenderTarget(mirrors[0].target);
      swap("simple");
      const done = renderer.compileAsync(scene, source);
      swap("own");
      renderer.setRenderTarget(null);
      return done;
    },
    // Asil cizimden once. Golge haritasi bir onceki kareden. all: isinma
    // turu, kapali aynalar da ciziliyor.
    render(source, all = false) {
      const auto = renderer.shadowMap.autoUpdate;
      let ready = false;
      for (const m of mirrors) {
        point.set(0, 0, m.z + units[m.unit].group.position.z).applyMatrix4(root.matrixWorld);
        normal.set(0, 0, m.face).transformDirection(root.matrixWorld);
        toCamera.setFromMatrixPosition(source.matrixWorld).sub(point);
        // Yuzey yandan gorunuyorsa ayna kapaniyor.
        const facing = toCamera.normalize().dot(normal);
        m.on.value = THREE.MathUtils.smoothstep(facing, 0.05, 0.2);
        if (m.on.value === 0 && !all) continue;
        if (!ready) {
          ready = true;
          renderer.shadowMap.autoUpdate = false;
          swap("simple");
        }
        aim(source);
        camera.layers.set(m.layer);
        renderer.setRenderTarget(m.target);
        renderer.render(scene, camera);
      }
      if (!ready) return;
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = auto;
      swap("own");
    },
    dispose() {
      for (const m of mirrors) m.target.dispose();
    },
  };
}
