"use client";

/**
 * The top bar of both pages (R7): navigation and the tenant field, plus —
 * on `/chat` only — the optional user-id field (ARCH page table for
 * `/chat`). The tenant lives in `useTenant` — typed here once, stored in
 * the browser, and read by every page — so this component takes no props
 * and reports nothing: a page that depends on the tenant reads the same
 * store. The user id is read the same way, through `useUserId` below.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";
import { useTenant } from "@/hooks/useTenant";

/**
 * The optional user id (R4: identity stays caller-asserted). It is the
 * `X-User-Id` the chat page sends on a conversation's first message, which
 * binds the conversation's owner once — the owner long-term memory is
 * written for.
 *
 * Unlike the tenant it is not stored in the browser (the ARCH stores the
 * tenant only): it lives for the page session, so it survives moving
 * between the two pages and is empty again on the next browser session.
 */
let currentUserId = "";
const userIdListeners = new Set<() => void>();

function subscribeUserId(listener: () => void): () => void {
  userIdListeners.add(listener);
  return () => {
    userIdListeners.delete(listener);
  };
}

export interface UserIdState {
  /** The field's text, exactly as typed. */
  value: string;
  /** The effective user id: `value` trimmed; `""` when blank (then no header is sent). */
  userId: string;
  /** Store a new value, as typed. */
  setUserId: (value: string) => void;
}

export function useUserId(): UserIdState {
  const value = useSyncExternalStore(subscribeUserId, () => currentUserId, () => "");

  const setUserId = useCallback((next: string) => {
    currentUserId = next;
    for (const listener of userIdListeners) listener();
  }, []);

  return { value, userId: value.trim(), setUserId };
}

const INPUT =
  "rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";

export default function TopBar() {
  const { value, setValue } = useTenant();
  const { value: userIdValue, setUserId } = useUserId();
  // The user id belongs to the chat page: the conversation's owner.
  const onChat = usePathname() === "/chat";

  return (
    <header className="mb-6 border-b border-neutral-300 pb-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <nav aria-label="Main" className="flex items-baseline gap-6">
          <span className="font-semibold">Customer Support Agent</span>
          <Link href="/" className="underline-offset-4 hover:underline">
            Ingestion
          </Link>
          <Link href="/chat" className="underline-offset-4 hover:underline">
            Chat
          </Link>
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label htmlFor="tenant" className="text-sm">
            Tenant
          </label>
          <input
            id="tenant"
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="tenant id"
            autoComplete="off"
            spellCheck={false}
            className={`w-48 max-w-full ${INPUT}`}
          />
          {onChat ? (
            <>
              <label htmlFor="user-id" className="ml-4 text-sm">
                User id
              </label>
              <input
                id="user-id"
                type="text"
                value={userIdValue}
                onChange={(event) => setUserId(event.target.value)}
                placeholder="optional"
                autoComplete="off"
                spellCheck={false}
                className={`w-40 max-w-full ${INPUT}`}
              />
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
