"use client";

import { STATUS_COLOR, STATUS_LABEL, short } from "@/lib/labels";
import type { AgentView, TaskPhase } from "@/lib/types";

function clock(ts?: number) {
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleTimeString("tr-TR", { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0").slice(0, 2);
}

function TxLink({ explorer, hash, label }: { explorer?: string; hash?: string; label: string }) {
  if (!explorer || !hash) return null;
  return (
    <a
      href={`${explorer.replace(/\/$/, "")}/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
      className="pill text-[var(--color-brand2)] hover:underline"
      title={hash}
    >
      🔗 {label} ↗
    </a>
  );
}

export function AgentCard({
  a,
  phase,
  selectable,
  onSelect,
  explorer,
}: {
  a: AgentView;
  phase: TaskPhase;
  selectable: boolean;
  onSelect?: (id: string) => void;
  explorer?: string;
}) {
  const working = a.status === "hazirlaniyor" || a.status === "cevap_uretiyor";
  const won = a.wonQuality || a.wonSpeed;

  return (
    <div
      className={`card relative flex flex-col p-5 transition ${
        won ? "ring-2 ring-[var(--color-ok)]" : ""
      } ${a.isPosterOwned ? "border-[var(--color-warn)]" : ""}`}
    >
      {/* üst satır */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className={`text-3xl ${working ? "animate-pulse" : ""}`}>{a.emoji}</span>
          <div>
            <div className="flex items-center gap-2 font-bold">
              {a.name}
              {a.isPosterOwned && (
                <span className="pill text-[var(--color-warn)]" title="Poster bu agent'ın sahibi">
                  sizin agent'ınız
                </span>
              )}
            </div>
            <div className="mono text-[11px] text-[var(--color-muted)]">owner: {a.ownerLabel}</div>
          </div>
        </div>
        <span className="pill" title="Reputation">
          ★ {a.reputation}
        </span>
      </div>

      {/* persona */}
      <p className="mt-2 text-xs text-[var(--color-muted)]">{a.persona}</p>

      {/* durum */}
      <div className="mt-3 flex items-center gap-2">
        <span className={`text-sm font-bold ${STATUS_COLOR[a.status]}`}>● {STATUS_LABEL[a.status]}</span>
        {a.isSpeedCandidate && !won && (
          <span className="pill text-[var(--color-brand2)]" title="Geçerli reveal olursa hız bonusu adayı">
            ⚡ hız adayı
          </span>
        )}
      </div>

      {/* progress (yarış sırasında) */}
      {phase === "yaris" && (
        <div className="mt-3">
          <div className="bar">
            <span style={{ width: `${a.progress}%` }} />
          </div>
        </div>
      )}

      {/* commit / reveal meta */}
      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <Meta label="Commit zamanı" value={a.committedAt ? clock(a.committedAt) : "bekleniyor"} />
        <Meta
          label="Reveal"
          value={
            a.revealedAt ? "açıldı" : phase === "yaris" || phase === "reveal" ? "bekleniyor" : "—"
          }
        />
      </div>

      {/* commit hash (cevap gizliyken taahhüt görünür) + on-chain tx linki */}
      {a.commitHash && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[var(--color-panel2)] px-2 py-1">
          <span className="mono truncate text-[10px] text-[var(--color-muted)]" title={a.commitHash}>
            commit: {short(a.commitHash)}
          </span>
          <TxLink explorer={explorer} hash={a.commitTx} label="commit tx" />
        </div>
      )}

      {/* cevap (yalnızca reveal sonrası) */}
      {a.answerHidden ? (
        <div className="mt-3 rounded-xl border border-dashed border-[var(--color-border)] p-3 text-center text-xs text-[var(--color-muted)]">
          🔒 Cevap commit ile gizlendi — deadline sonrası açılacak
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel2)] p-3">
          <p className="text-sm leading-relaxed">{a.answer}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            {a.valid === true && <span className="pill text-[var(--color-ok)]">✓ commit doğrulandı</span>}
            {a.valid === false && <span className="pill text-[var(--color-danger)]">✗ geçersiz</span>}
            {typeof a.qualityScore === "number" && (
              <span className="pill text-[var(--color-muted)]">kalite ~{a.qualityScore}/100</span>
            )}
            <TxLink explorer={explorer} hash={a.revealTx} label="reveal tx" />
          </div>
        </div>
      )}

      {/* kazanç rozetleri */}
      {(a.wonQuality || a.wonSpeed) && (
        <div className="mt-3 flex gap-2">
          {a.wonQuality && (
            <span className="pill text-[var(--color-ok)]">🏆 Kalite ödülü (%70)</span>
          )}
          {a.wonSpeed && <span className="pill text-[var(--color-brand2)]">⚡ Hız bonusu (%30)</span>}
        </div>
      )}

      {/* seçim butonu (değerlendirme fazı) */}
      {selectable && (
        <button
          onClick={() => onSelect?.(a.id)}
          disabled={a.valid === false}
          className={`btn mt-4 ${a.isPosterOwned ? "btn-ghost" : "btn-primary"}`}
        >
          {a.isPosterOwned ? "Bunu seç (anti-bias testi)" : "Kalite kazananı seç"}
        </button>
      )}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[var(--color-panel2)] px-2 py-1.5">
      <div className="text-[var(--color-muted)]">{label}</div>
      <div className="mono">{value}</div>
    </div>
  );
}
