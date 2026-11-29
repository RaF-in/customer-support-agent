import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Customer Support Agent — test frontend",
  description:
    "A local test tool for the customer support agent: document ingestion and streaming chat.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="mx-auto max-w-6xl px-4 py-6">
        <header className="mb-6 border-b border-neutral-300 pb-3">
          <nav aria-label="Main" className="flex items-baseline gap-6">
            <span className="font-semibold">Customer Support Agent</span>
            <Link href="/" className="underline-offset-4 hover:underline">
              Ingestion
            </Link>
            <Link href="/chat" className="underline-offset-4 hover:underline">
              Chat
            </Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
