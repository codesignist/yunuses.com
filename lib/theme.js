import { useSyncExternalStore } from "react";

// Tema <html> uzerindeki data-theme'de yasiyor (ThemeInit ilk boyamadan once
// yaziyor); okuyanlar ayrica state'te kopyasini tutmuyor. Sunucuda bilinmiyor:
// hydration'da null, hemen sonra gercek deger.
const EVENT = "themechange";

export const readTheme = () => document.documentElement.getAttribute("data-theme");

export function applyTheme(next) {
  document.documentElement.setAttribute("data-theme", next);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
}

const subscribe = (onChange) => {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
};
const readOnServer = () => null;

export const useTheme = () => useSyncExternalStore(subscribe, readTheme, readOnServer);
