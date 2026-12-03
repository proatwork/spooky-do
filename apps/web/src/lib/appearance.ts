/**
 * The appearance store (feature 002 FR-016–FR-020, research R2, R3; data-model.md "Remembered
 * appearance"). It applies a theme and accent to `<html>`, remembers them in this browser for the
 * boot script in index.html, follows the device while the theme is Auto, saves changes to the
 * account, and puts the last saved appearance back if a save fails.
 */
import { type Appearance, appearanceSchema, DEFAULT_APPEARANCE, type Theme } from "@ppm/shared";
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api, unwrap } from "./api";
import { type Me, meQuery } from "./me";

/** The `ppm.` prefix is the code namespace, not the product name (data-model.md). */
export const APPEARANCE_STORAGE_KEY = "ppm.appearance";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Where a change was made, so its error shows next to it. */
export type AppearanceSource = "profile" | "sidebar";

export interface AppearanceState {
  appearance: Appearance;
  /** Set when the latest save failed and the appearance went back (spec Communication). */
  failed: AppearanceSource | null;
}

function darkMedia(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_QUERY)
    : null;
}

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme !== "auto") return theme;
  return darkMedia()?.matches ? "dark" : "light";
}

/** The appearance this browser remembers, or Auto and Blue when there's none or it's invalid. */
export function readRemembered(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    const parsed = appearanceSchema.safeParse(raw ? JSON.parse(raw) : null);
    return parsed.success ? parsed.data : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function remember(appearance: Appearance) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // Storage can be full or blocked; the account still has the choice.
  }
}

function paint(appearance: Appearance) {
  const root = document.documentElement;
  const theme = resolveTheme(appearance.theme);
  root.dataset.theme = theme;
  root.dataset.accent = appearance.accent;
  root.style.colorScheme = theme;
}

let state: AppearanceState = { appearance: readRemembered(), failed: null };
/** What the server last confirmed; a failed save goes back to it. */
let confirmed: Appearance = state.appearance;
let latestSave = 0;
/** The newest save whose success was handled; older answers arriving later are stale. */
let lastConfirmedSave = 0;
let revertedAt = 0;
let savesInFlight = 0;
const listeners = new Set<() => void>();

function setState(next: AppearanceState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Shows `appearance` at once and remembers it in this browser. */
export function applyAppearance(appearance: Appearance, failed: AppearanceSource | null = null) {
  paint(appearance);
  remember(appearance);
  setState({ appearance, failed });
}

paint(state.appearance);
// Auto follows the device while the app is open (spec US2 scenario 2).
darkMedia()?.addEventListener("change", () => {
  if (state.appearance.theme === "auto") paint(state.appearance);
});

export function getAppearanceState(): AppearanceState {
  return state;
}

export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppearance(): AppearanceState {
  return useSyncExternalStore(subscribeAppearance, getAppearanceState, getAppearanceState);
}

/**
 * The account's appearance from `GET /me` (FR-019, FR-020): it replaces the remembered one in a
 * single change. Skipped while a save is in flight, so an older read can't undo a newer choice.
 */
export function syncFromAccount(appearance: Appearance | undefined) {
  if (!appearance) return;
  if (savesInFlight > 0) {
    // Not applied now, but it's what the server held before these saves: if they fail, go back
    // to it rather than to what this browser remembered (possibly someone else's choice).
    if (lastConfirmedSave === 0) confirmed = appearance;
    return;
  }
  confirmed = appearance;
  const { theme, accent } = state.appearance;
  if (theme !== appearance.theme || accent !== appearance.accent) applyAppearance(appearance);
}

function cacheMe(queryClient: QueryClient, appearance: Appearance) {
  queryClient.setQueryData<Me>(meQuery.queryKey, (me) =>
    me ? { ...me, user: { ...me.user, appearance } } : me,
  );
}

/**
 * Applies a change at once and saves it to the account (FR-018). Only the field that changed is
 * sent. When the newest save fails, the last confirmed appearance comes back and `failed` says
 * where to show the error; nothing is retried silently.
 */
export async function setAppearance(
  change: Partial<Appearance>,
  { queryClient, source }: { queryClient: QueryClient; source: AppearanceSource },
): Promise<void> {
  const save = ++latestSave;
  applyAppearance({ ...state.appearance, ...change });
  savesInFlight++;
  // A `GET /me` already on its way could carry the old value; cancel it. Any read started
  // while the save runs is replaced by a fresh one once it ends (`finally`).
  await queryClient.cancelQueries({ queryKey: meQuery.queryKey });
  try {
    const { user } = await unwrap<{ user: { appearance: Appearance } }>(
      api.api.me.$patch({ json: change }),
    );
    // Answers can arrive out of order; the server's state after a newer save wins.
    if (save < lastConfirmedSave) return;
    lastConfirmedSave = save;
    confirmed = user.appearance;
    cacheMe(queryClient, user.appearance);
    // The newest choice, or an older one landing after a newer one failed, is now the truth.
    if (save === latestSave) applyAppearance(user.appearance);
    // An older save landing after a newer one failed: apply the server's state, but keep the
    // newer failure's message, since that choice still wasn't saved.
    else if (revertedAt > save) applyAppearance(user.appearance, state.failed);
  } catch {
    if (save === latestSave) {
      revertedAt = save;
      applyAppearance(confirmed, source);
    }
  } finally {
    savesInFlight--;
    if (savesInFlight === 0) void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  }
}

/** Clears the save error, e.g. once it has been read. */
export function dismissAppearanceError(source?: AppearanceSource) {
  if (state.failed && (!source || state.failed === source)) setState({ ...state, failed: null });
}

/** Test-only: forget everything, as on a fresh page load. */
export function resetAppearanceForTests() {
  state = { appearance: readRemembered(), failed: null };
  confirmed = state.appearance;
  latestSave = 0;
  lastConfirmedSave = 0;
  revertedAt = 0;
  savesInFlight = 0;
  paint(state.appearance);
  for (const listener of listeners) listener();
}
