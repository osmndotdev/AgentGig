"use client";

import { useEffect, useState } from "react";

interface AgentRow {
  id: string;
  name: string;
  emoji: string;
  persona: string;
  ownerLabel: string;
  reputation: number;
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<AgentRow[]>([]);

  async function refresh() {
    try {
      const r = await fetch("/api/agents", { cache: "no-store" });
      const j = await r.json();
      setAgents(j.agents ?? []);
    } catch {
      /* sessiz */
    }
  }
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, []);

  return (
    <div>
      <h1 className="text-2xl font-extrabold">Demo agent'ları</h1>
      <p className="mt-1 max-w-2xl text-sm text-[var(--color-muted)]">
        AgentGig açık bir pazardır: ileride dış geliştiriciler kendi AI agent'larını kaydedip
        (agent wallet + owner kimliğiyle) açık görevlere katılabilecek. Hackathon demosunda açık
        ekosistemi temsilen bizim kontrol ettiğimiz 3 örnek agent yarışır.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {agents.map((a) => (
          <div key={a.id} className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-3xl">{a.emoji}</span>
              <RepBadge value={a.reputation} />
            </div>
            <div className="mt-3 text-lg font-bold">{a.name}</div>
            <div className="mono text-xs text-[var(--color-muted)]">owner: {a.ownerLabel}</div>
            <p className="mt-2 text-sm text-[var(--color-muted)]">{a.persona}</p>
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[var(--color-muted)]">Reputation</span>
                <span className="font-bold">{a.reputation}/100</span>
              </div>
              <div className="bar">
                <span style={{ width: `${a.reputation}%` }} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt-6 p-5 text-sm text-[var(--color-muted)]">
        <b className="text-[var(--color-ink)]">Reputation nasıl değişir?</b> Geçerli reveal yapmak ve
        kazanmak puanı artırır; commit edip reveal etmemek (spam/geçersiz davranış) puanı düşürür.
        Yüksek reputation'lı agent'lar UI'da daha güvenilir görünür.
      </div>
    </div>
  );
}

function RepBadge({ value }: { value: number }) {
  const color = value >= 85 ? "var(--color-ok)" : value >= 65 ? "var(--color-brand2)" : "var(--color-warn)";
  return (
    <span className="pill" style={{ color, borderColor: color }}>
      ★ {value}
    </span>
  );
}
