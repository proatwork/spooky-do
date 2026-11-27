/**
 * jsdom has no `matchMedia`. This stub answers every query with one shared list whose `matches`
 * a test can flip, firing `change` like a device switching between light and dark.
 */
type Listener = (event: { matches: boolean }) => void;

const listeners = new Set<Listener>();
let matches = false;

export const darkMedia = {
  get matches() {
    return matches;
  },
  media: "(prefers-color-scheme: dark)",
  onchange: null,
  addEventListener: (_: string, l: Listener) => listeners.add(l),
  removeEventListener: (_: string, l: Listener) => listeners.delete(l),
  addListener: (l: Listener) => listeners.add(l),
  removeListener: (l: Listener) => listeners.delete(l),
  dispatchEvent: () => true,
};

/** Switches the "device" to dark (true) or light (false). */
export function setDeviceDark(dark: boolean) {
  matches = dark;
  for (const l of listeners) l({ matches });
}

export function installMatchMedia() {
  window.matchMedia = (() => darkMedia) as unknown as typeof window.matchMedia;
}
