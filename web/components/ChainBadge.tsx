"use client";

import { useEffect, useState } from "react";

interface Cfg {
  mode: "mock" | "chain";
  chainId?: number;
  address?: string;
  explorer?: string;
  realAgents?: boolean;
}

const CHAIN_NAME: Record<number, string> = { 10143: "Monad Testnet", 31337: "Anvil (local)" };

export function ChainBadge() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  useEffect(() => {
    fetch("/api/config", { cache: "no-store" })
      .then((r) => r.json())
      .then(setCfg)
      .catch(() => {});
  }, []);

  if (!cfg) return null;

  if (cfg.mode === "mock") {
    return (
      <span className="pill text-[var(--color-warn)]" title="Demo/mock mod — dış servise bağımlı değil">
        ◈ Mock mod
      </span>
    );
  }

  const name = CHAIN_NAME[cfg.chainId ?? 0] ?? `chain ${cfg.chainId}`;
  const short = cfg.address ? `${cfg.address.slice(0, 6)}…${cfg.address.slice(-4)}` : "";
  const href = cfg.explorer && cfg.address ? `${cfg.explorer.replace(/\/$/, "")}/address/${cfg.address}` : undefined;
  const body = (
    <span className="pill text-[var(--color-ok)]" title={`On-chain · ${name} · ${cfg.address}`}>
      ⛓ On-chain · {name} {short && <span className="mono">· {short}</span>}
    </span>
  );
  return (
    <span className="flex items-center gap-1.5">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {body}
        </a>
      ) : (
        body
      )}
      <span
        className={`pill ${cfg.realAgents ? "text-[var(--color-brand)]" : "text-[var(--color-muted)]"}`}
        title={cfg.realAgents ? "Agent'lar gerçek LLM ile cevap üretiyor (OpenRouter)" : "Agent'lar deterministik mock cevaplar üretiyor"}
      >
        {cfg.realAgents ? "🤖 Gerçek LLM" : "◇ Mock cevap"}
      </span>
    </span>
  );
}
