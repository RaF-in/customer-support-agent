"use client";

/**
 * The tenant shared by both pages (R7): typed by the tester once, stored
 * in the browser, and read back on every page open. The browser's storage
 * is the source of truth, so both pages (and two tabs) always agree.
 *
 * A blank or whitespace-only value is an empty tenant (developer decision
 * 5). The effective tenant has no surrounding whitespace — the backend
 * would otherwise treat `" acme "` and `"acme"` as two tenants — while
 * `value` keeps the text exactly as typed, so a space can be typed mid-word.
 */

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "tenant";

export interface TenantState {
  /** The field's text, exactly as typed. */
  value: string;
  /** The effective tenant: `value` trimmed; `""` when blank. */
  tenant: string;
  /** Store a new value, as typed. */
  setValue: (value: string) => void;
}

// The store: browser storage, with an in-memory copy as the fallback when
// storage is unavailable (a blocked context). The value is read once and
// re-read only after it may have changed, so every render sees one value.
const listeners = new Set<() => void>();
let cached: string | null = null;
let memory = "";

function read(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return memory;
  }
}

function current(): string {
  if (cached === null) cached = read();
  return cached;
}

function notify(): void {
  for (const listener of listeners) listener();
}

// Another tab changed the tenant: what was read is stale.
function onStorage(): void {
  cached = null;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): string {
  return current();
}

function getServerSnapshot(): string {
  // Nothing is stored on the server; the stored value is read after
  // hydration, on the first browser render.
  return "";
}

export function useTenant(): TenantState {
  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback((next: string) => {
    // A blank value clears the tenant: nothing is left stored for the
    // next page open to read.
    const blank = next.trim() === "";
    try {
      if (blank) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      memory = blank ? "" : next;
    }
    cached = blank ? "" : next;
    notify();
  }, []);

  return { value, tenant: value.trim(), setValue };
}
