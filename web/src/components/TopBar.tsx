"use client";

/**
 * The top bar of both pages (R7): navigation and the tenant field. The
 * tenant lives in `useTenant` — typed here once, stored in the browser,
 * and read by every page — so this component takes no props and reports
 * nothing: a page that depends on the tenant reads the same store.
 */

import Link from "next/link";
import { useTenant } from "@/hooks/useTenant";

export default function TopBar() {
  const { value, setValue } = useTenant();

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
        <div className="ml-auto flex items-center gap-2">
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
            className="w-48 max-w-full rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          />
        </div>
      </div>
    </header>
  );
}
