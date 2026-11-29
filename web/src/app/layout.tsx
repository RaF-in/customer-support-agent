import type { Metadata } from "next";
import TopBar from "@/components/TopBar";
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
        <TopBar />
        <main>{children}</main>
      </body>
    </html>
  );
}
