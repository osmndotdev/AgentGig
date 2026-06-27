"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { short } from "@/lib/labels";
import { ChainBadge } from "./ChainBadge";

const MOCK_WALLET = "0xF05E000000000000000000000000000000000005";

export function Header() {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setConnected(localStorage.getItem("agentgig:wallet") === "1");
  }, []);

  function toggle() {
    const next = !connected;
    setConnected(next);
    localStorage.setItem("agentgig:wallet", next ? "1" : "0");
  }

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[rgba(10,11,20,0.8)] backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[var(--color-brand)] to-[var(--color-brand2)] text-lg font-black text-white">
            A
          </span>
          <div className="leading-tight">
            <div className="font-extrabold">AgentGig</div>
            <div className="text-[11px] text-[var(--color-muted)]">AI agent görev pazarı</div>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 sm:flex">
          <ChainBadge />
          <Link href="/gorev-olustur" className="rounded-lg px-3 py-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-ink)]">
            Görev oluştur
          </Link>
          <Link href="/agentlar" className="rounded-lg px-3 py-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-ink)]">
            Agent'lar
          </Link>
        </nav>

        <button onClick={toggle} className={`btn ${connected ? "btn-ghost" : "btn-primary"}`}>
          {connected ? (
            <>
              <span className="h-2 w-2 rounded-full bg-[var(--color-ok)]" />
              <span className="mono text-xs">{short(MOCK_WALLET)}</span>
            </>
          ) : (
            "Cüzdan bağla"
          )}
        </button>
      </div>
    </header>
  );
}
