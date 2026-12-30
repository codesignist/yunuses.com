"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import LabOptionBar from "components/molecules/LabOptionBar";
import useLabKeys from "lib/useLabKeys";
import { readTheme, useTheme } from "lib/theme";
import { hasWebGL2, markWebGL2Unavailable, useWebGL2 } from "lib/webgl";
import { LABELS } from "./parts";
import { createScene } from "./scene";
import { createSound } from "./sound";
import { SLOWDOWN, VIEWS, VIEW_IDS } from "./views";

const VIEW_OPTIONS = VIEW_IDS.map((id) => ({ id, label: VIEWS[id].label }));

export default function Saat() {
  const containerRef = useRef(null);
  const labelRefs = useRef(new Map());
  const sceneRef = useRef(null);
  const soundRef = useRef(null);
  const [active, setActive] = useState("saat");
  const activeRef = useRef("saat");
  const [ready, setReady] = useState(false);
  const [audible, setAudible] = useState(false);
  const theme = useTheme();
  const webgl2 = useWebGL2();

  useLabKeys(VIEW_IDS, setActive);

  useEffect(() => {
    if (activeRef.current === active) return;
    activeRef.current = active;
    sceneRef.current?.setView(active);
  }, [active]);

  useEffect(() => {
    if (theme) sceneRef.current?.setTheme(theme);
  }, [theme]);

  // S: ses. Ses baglami tarayicida ancak bir tusla ya da tiklamayla aciliyor.
  useEffect(() => {
    soundRef.current?.set(audible);
  }, [audible]);
  useEffect(() => {
    function onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.key === "s" || e.key === "S") setAudible((v) => !v);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Ekran okuyucu icin saat; dakikada bir.
  useEffect(() => {
    const tell = () => {
      const time = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
      containerRef.current?.setAttribute("aria-label", `Çalışan mekanik saat, ${time}`);
    };
    tell();
    const id = setInterval(tell, 20000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !webgl2 || !hasWebGL2()) return;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      markWebGL2Unavailable();
      return;
    }
    const canvas = renderer.domElement;
    canvas.style.cssText = "display:block;width:100%;height:100%";
    container.appendChild(canvas);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sound = createSound();
    soundRef.current = sound;
    let gone = false;
    let scene = null;
    const first = { theme: readTheme(), view: activeRef.current };
    createScene({
      container,
      labels: labelRefs.current,
      renderer,
      themeId: first.theme,
      viewId: first.view,
      reduceMotion,
      sound,
      isGone: () => gone,
    }).then(async (built) => {
      if (!built) return;
      scene = built;
      sceneRef.current = scene;
      // Kurulurken tema ya da gorunum degismis olabilir.
      if (readTheme() !== first.theme) scene.setTheme(readTheme());
      if (activeRef.current !== first.view) scene.setView(activeRef.current);
      await scene.start();
      if (!gone) setReady(true);
    });

    // --- Surukleme, iki parmak, tekerlek ---
    const pointers = new Map();
    let pinch = 0;
    let moved = 0;

    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    function onDown(e) {
      if (e.button > 0 || !scene) return;
      container.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) pinch = spread();
      moved = e.timeStamp;
      scene.hold(true);
      container.style.cursor = "grabbing";
    }
    function onMove(e) {
      if (!scene) return;
      if (e.pointerType === "mouse") {
        const r = container.getBoundingClientRect();
        scene.look(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      }
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 1) {
        scene.drag(dx, dy, Math.max(0.004, (e.timeStamp - moved) / 1000));
        moved = e.timeStamp;
      } else if (pointers.size === 2 && pinch > 0) {
        const d = spread();
        scene.zoom(d / pinch);
        pinch = d;
      }
    }
    function onUp(e) {
      if (!pointers.delete(e.pointerId)) return;
      pinch = 0;
      if (pointers.size > 0) return;
      // Birakmadan once durulduysa savrulma yok.
      if (e.timeStamp - moved > 80) scene.settle();
      scene.hold(false);
      container.style.cursor = "grab";
    }
    const onLeave = () => scene?.look(0, 0);
    // Adim kaydirma miktariyla orantili; ctrl+wheel trackpad'de iki parmakla
    // yakinlastirma, degerleri kucuk geliyor (bkz. Attractors).
    function onWheel(e) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1;
      const limit = e.ctrlKey ? 20 : 150;
      const d = Math.max(-limit, Math.min(limit, e.deltaY * unit));
      scene?.zoom(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.001)));
    }
    container.addEventListener("pointerdown", onDown);
    container.addEventListener("pointermove", onMove);
    container.addEventListener("pointerup", onUp);
    container.addEventListener("pointercancel", onUp);
    container.addEventListener("wheel", onWheel, { passive: false });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      gone = true;
      container.removeEventListener("pointerdown", onDown);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerup", onUp);
      container.removeEventListener("pointercancel", onUp);
      container.removeEventListener("wheel", onWheel);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      sceneRef.current = null;
      soundRef.current = null;
      sound.dispose();
      scene?.dispose();
      renderer.dispose();
      // Baglami hemen birak, GPU bellegi cop toplayiciyi beklemesin.
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [webgl2]);

  if (!webgl2) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-muted text-sm px-6 text-center">
        Tarayıcın bu deneyi çalıştıramıyor. Başka bir tarayıcıda ya da cihazda dene.
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* Tuvali three kendisi ekliyor; ad kapsayicida. */}
      <div
        ref={containerRef}
        role="img"
        aria-label="Çalışan mekanik saat"
        className={`absolute inset-0 touch-none select-none transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}
        style={{ cursor: "grab" }}
      />

      {/* Parca adlari: konumlarini her karede sahne veriyor. */}
      <div data-chrome className="absolute inset-0 pointer-events-none" aria-hidden={active !== "parcalar"}>
        {LABELS.map((label) => (
          <div
            key={label.id}
            ref={(el) => {
              if (el) labelRefs.current.set(label.id, el);
              else labelRefs.current.delete(label.id);
            }}
            className="absolute top-0 left-0 opacity-0 whitespace-nowrap will-change-transform"
          >
            <svg aria-hidden="true" className="absolute top-0 left-0 w-px h-px overflow-visible text-fg/45">
              <line stroke="currentColor" strokeWidth="1" />
              <circle r="2" fill="currentColor" />
            </svg>
            <div className="text-meta leading-tight font-medium text-fg">{label.name}</div>
            <div className="text-label leading-tight text-muted">{label.note}</div>
          </div>
        ))}
      </div>

      {/* data-chrome: sunucuda da ciziliyor, sayfanin markdown'ina girmesin. */}
      {!ready && (
        <div data-chrome className="absolute inset-0 flex items-center justify-center text-label text-muted pointer-events-none">
          Saat kuruluyor...
        </div>
      )}

      <div className="fixed bottom-4 left-4 z-30 flex flex-col gap-2 items-start">
        <div data-chrome className="text-label text-muted bg-bg/80 backdrop-blur-md rounded-md px-2 py-1 pointer-events-none" aria-live="polite">
          {active === "esapman" ? (
            <>Saat burada {SLOWDOWN} kat yavaş işliyor. Başka görünüme geçince doğru zamana döner.</>
          ) : (
            <>
              <span className="pointer-coarse:hidden">Sürükleyerek döndür, tekerlekle yakınlaş.</span>
              <span className="hidden pointer-coarse:inline">Sürükleyerek döndür, iki parmakla yakınlaş.</span>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-stretch">
          <LabOptionBar options={VIEW_OPTIONS} active={active} onSelect={setActive} tone="theme" />
          <button
            type="button"
            data-chrome
            aria-pressed={audible}
            onClick={() => setAudible((v) => !v)}
            className={`inline-flex items-center gap-1.5 border border-line rounded-lg px-3 py-1.5 text-[12px] backdrop-blur-md transition ${
              audible ? "bg-fg text-bg" : "bg-bg/80 text-muted hover:text-fg"
            }`}
          >
            <kbd
              className={`text-[10px] leading-none px-1 py-0.5 rounded border pointer-coarse:hidden ${
                audible ? "bg-bg/15 border-bg/20 text-bg/70" : "bg-surface border-line text-faint"
              }`}
            >
              S
            </kbd>
            Ses
          </button>
        </div>
      </div>
    </div>
  );
}
