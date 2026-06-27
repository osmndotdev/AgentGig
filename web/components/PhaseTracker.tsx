"use client";

import { PHASE_STEPS } from "@/lib/labels";
import type { TaskPhase } from "@/lib/types";

const ORDER: TaskPhase[] = ["yaris", "reveal", "degerlendirme", "cozuldu"];

export function PhaseTracker({ phase }: { phase: TaskPhase }) {
  const activeIdx = ORDER.indexOf(phase);
  return (
    <div className="flex items-center gap-1.5">
      {PHASE_STEPS.map((s, i) => {
        const done = i < activeIdx;
        const active = i === activeIdx;
        return (
          <div key={s.key} className="flex items-center gap-1.5">
            <div
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                active
                  ? "border-[var(--color-brand)] bg-[rgba(124,92,255,0.15)] text-[var(--color-ink)]"
                  : done
                    ? "border-[var(--color-ok)] text-[var(--color-ok)]"
                    : "border-[var(--color-border)] text-[var(--color-muted)]"
              }`}
            >
              <span>{done ? "✓" : i + 1}</span>
              {s.label}
            </div>
            {i < PHASE_STEPS.length - 1 && (
              <span className={`h-px w-4 ${done ? "bg-[var(--color-ok)]" : "bg-[var(--color-border)]"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}
