import { useSyncExternalStore } from "react";
import type { LobbyState } from "@aporia/protocol";
import { messages, errors } from "./messages.ts";
export type Locale = "ko" | "en";
export function initialLocale(saved: string | null, browser: string): Locale {
  return saved === "ko" || saved === "en" ? saved : /^ko(?:-|$)/i.test(browser) ? "ko" : "en";
}
const key = "aporia.language";
function detect() {
  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* Storage can be disabled in embeds. */
  }
  return initialLocale(saved, globalThis.navigator?.language ?? "en");
}
let locale = detect();
const listeners = new Set<() => void>();
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
export function useLocale() {
  return useSyncExternalStore(subscribe, () => locale);
}
export function setLocale(value: Locale) {
  locale = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep the selection for this session. */
  }
  for (const update of listeners) update();
}
export function msg(id: keyof typeof messages, ...args: (string | number | undefined)[]) {
  return messages[id][locale === "ko" ? 0 : 1].replace(/\{(\d+)\}/g, (_, n) =>
    String(args[Number(n)] ?? ""),
  );
}
export function seatName(seat: LobbyState["seats"][number], index: number) {
  return seat?.kind === "bot" ? msg("bot", index + 1) : (seat?.name ?? msg("empty"));
}
export function errorText(code: string) {
  const id = Object.hasOwn(errors, code)
    ? code
    : code.endsWith("_LIMIT") || code === "LENGTH"
      ? "LIMIT"
      : "INTERNAL";
  return errors[id][locale === "ko" ? 0 : 1];
}
