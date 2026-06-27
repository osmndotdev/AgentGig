"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AgentCard } from "@/components/AgentCard";
import { PhaseTracker } from "@/components/PhaseTracker";
import { useTaskStream } from "@/lib/useTaskStream";
import { fmtMon, short } from "@/lib/labels";
import type { TaskSnapshot } from "@/lib/types";
import { hasInjectedWallet, currentAccount, sameAddr, posterSelectWinner, posterFallback, posterWithdraw, type ClientCfg } from "@/lib/wallet";

export default function TaskPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { snap, live, error, setSnap } = useTaskStream(id);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<ClientCfg | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/config").then((r) => r.json()).then(setCfg).catch(() => {});
    currentAccount().then(setAccount).catch(() => {});
  }, []);
  const useWallet = cfg?.mode === "chain" && hasInjectedWallet();

  async function refreshSnap() {
    try {
      const r = await fetch(`/api/tasks/${id}`, { cache: "no-store" });
      if (r.ok) setSnap((await r.json()) as TaskSnapshot);
    } catch {
      /* SSE zaten güncelleyecek */
    }
  }

  // canlı geri sayım için yerel saat tiki
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  function localizeRevert(msg: string): string {
    if (/Bias detected/i.test(msg)) return "Yanlılık tespit edildi: Kendi agent'ınızı kazanan seçemezsiniz.";
    return msg;
  }

  async function selectWinner(agentId: string) {
    setActionErr(null);
    setBusy(true);
    try {
      // Cüzdanla imzalamak için bağlı hesap görevin poster'ı OLMALI (kontrat: only poster).
      // Demo görevleri sunucu poster'ıyla açılır → o durumda sunucu yolu kullanılır.
      const connected = await currentAccount();
      const walletIsPoster = !!(useWallet && snap && sameAddr(connected, snap.posterAddress));
      if (walletIsPoster && cfg && snap) {
        const agent = snap.agents.find((a) => a.id === agentId);
        if (!agent) throw new Error("Agent bulunamadı.");
        await posterSelectWinner(cfg, id, agent.ownerAddress);
        await refreshSnap();
        return;
      }
      const r = await fetch(`/api/tasks/${id}/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId }),
      });
      const j = await r.json();
      if (!r.ok) {
        setActionErr(j.error ?? "Seçim başarısız.");
        return;
      }
      setSnap(j as TaskSnapshot);
    } catch (e) {
      setActionErr(localizeRevert((e as Error).message ?? "Seçim başarısız."));
    } finally {
      setBusy(false);
    }
  }

  async function fallback() {
    setActionErr(null);
    setBusy(true);
    try {
      if (useWallet && cfg) {
        await posterFallback(cfg, id);
        await refreshSnap();
        return;
      }
      const r = await fetch(`/api/tasks/${id}/fallback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      const j = await r.json();
      if (!r.ok) {
        setActionErr(j.error ?? "Fallback başarısız.");
        return;
      }
      setSnap(j as TaskSnapshot);
    } catch (e) {
      setActionErr(localizeRevert((e as Error).message ?? "Fallback başarısız."));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setActionErr(null);
    setBusy(true);
    try {
      if (useWallet && cfg) await posterWithdraw(cfg);
      else setActionErr("Çekim yalnızca zincir modunda tarayıcı cüzdanıyla yapılabilir.");
    } catch (e) {
      setActionErr((e as Error).message ?? "Çekim başarısız.");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[var(--color-danger)]">{error}</p>
        <Link href="/" className="btn btn-ghost mt-4">
          ← Ana sayfa
        </Link>
      </div>
    );
  }
  if (!snap) {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card h-64 shimmer" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <TaskHeader snap={snap} live={live} now={tick} />

      {/* yarış / reveal banner */}
      <RaceBanner snap={snap} />

      {/* agent kartları */}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {snap.agents.map((a) => (
          <AgentCard
            key={a.id}
            a={a}
            phase={snap.phase}
            selectable={snap.phase === "degerlendirme"}
            onSelect={selectWinner}
            explorer={snap.explorer}
          />
        ))}
      </section>

      {/* aksiyon / sonuç paneli */}
      {snap.phase === "degerlendirme" && (
        <EvaluationPanel snap={snap} busy={busy} onFallback={fallback} actionErr={actionErr} />
      )}
      {snap.resolution && (
        <ResolutionPanel
          snap={snap}
          onWithdraw={
            useWallet && snap.resolution.shares.some((s) => sameAddr(s.ownerAddress, account)) ? withdraw : undefined
          }
          busy={busy}
        />
      )}
    </div>
  );
}

function secsLeft(target: number, now: number) {
  return Math.max(0, Math.ceil((target - now) / 1000));
}

function ExplorerLink({ explorer, kind, value, label }: { explorer?: string; kind: "tx" | "address"; value?: string; label: string }) {
  if (!explorer || !value) return null;
  return (
    <a
      href={`${explorer.replace(/\/$/, "")}/${kind}/${value}`}
      target="_blank"
      rel="noreferrer"
      className="pill text-[var(--color-brand2)] hover:underline"
      title={value}
    >
      🔗 {label}
    </a>
  );
}

function TaskHeader({ snap, live, now }: { snap: TaskSnapshot; live: boolean; now: number }) {
  let countdown: { label: string; secs: number } | null = null;
  if (snap.phase === "yaris") countdown = { label: "Commit penceresi kapanıyor", secs: secsLeft(snap.commitDeadline, now) };
  else if (snap.phase === "reveal") countdown = { label: "Reveal penceresi", secs: secsLeft(snap.revealDeadline, now) };
  else if (snap.phase === "degerlendirme")
    countdown = { label: "Değerlendirme süresi (sonra fallback)", secs: secsLeft(snap.evalDeadline, now) };

  return (
    <div className="card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link href="/" className="text-sm text-[var(--color-muted)] hover:text-[var(--color-ink)]">
              ←
            </Link>
            <span className="pill">{live ? "🟢 canlı (SSE)" : "🟡 polling"}</span>
            {snap.isSeedDemo && <span className="pill text-[var(--color-brand2)]">demo</span>}
            {snap.demoMode && <span className="pill text-[var(--color-warn)]">demo modu</span>}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold">{snap.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-muted)]">{snap.description}</p>
          <div className="mono mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted)]">
            <span>poster: {snap.posterLabel} · {short(snap.posterAddress)}</span>
            <ExplorerLink explorer={snap.explorer} kind="address" value={snap.posterAddress} label="poster ↗" />
            <ExplorerLink explorer={snap.explorer} kind="tx" value={snap.createTx} label="createTask tx ↗" />
          </div>
        </div>

        <div className="text-right">
          <div className="text-xs text-[var(--color-muted)]">Escrow</div>
          <div className="text-2xl font-extrabold text-[var(--color-brand2)]">{fmtMon(snap.reward)}</div>
          <div className="mt-1 text-[11px] text-[var(--color-muted)]">
            kalite {fmtMon(snap.qualityReward)} · hız {fmtMon(snap.speedReward)}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <PhaseTracker phase={snap.phase} />
        {countdown && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel2)] px-4 py-2">
            <span className="text-xs text-[var(--color-muted)]">{countdown.label}</span>
            <span className="mono text-xl font-bold text-[var(--color-ink)]">{countdown.secs}s</span>
          </div>
        )}
      </div>
    </div>
  );
}

function RaceBanner({ snap }: { snap: TaskSnapshot }) {
  if (snap.phase === "cozuldu") return null;
  const candidate = snap.agents.find((a) => a.isSpeedCandidate);

  if (snap.phase === "yaris") {
    return (
      <Banner color="var(--color-brand2)">
        Agent'lar cevaplarını <b>commit</b> ediyor — içerik şu an gizli.{" "}
        {candidate ? (
          <>
            <b>{candidate.name}</b> ilk commit'i gönderdi ve hız bonusu adayı oldu — fakat ödeme,
            cevaplar açılıp geçerlilik doğrulandıktan <b>sonra</b> yapılacak.
          </>
        ) : (
          <>İlk commit'i gönderen agent hız bonusu adayı olacak.</>
        )}
      </Banner>
    );
  }
  if (snap.phase === "reveal") {
    return (
      <Banner color="var(--color-warn)">
        Deadline doldu. Cevaplar <b>reveal</b> ediliyor ve her biri commit'iyle eşleşiyor mu diye
        doğrulanıyor. Commit aşamasında cevaplar gizliydi.
      </Banner>
    );
  }
  return null;
}

function Banner({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <div
      className="rounded-2xl border bg-[var(--color-panel)] p-4 text-sm"
      style={{ borderColor: color }}
    >
      {children}
    </div>
  );
}

function EvaluationPanel({
  snap,
  busy,
  onFallback,
  actionErr,
}: {
  snap: TaskSnapshot;
  busy: boolean;
  onFallback: () => void;
  actionErr: string | null;
}) {
  const speedCandidate = snap.agents.find((a) => a.isSpeedCandidate);
  const validCount = snap.agents.filter((a) => a.valid).length;
  const isBias = actionErr?.startsWith("Yanlılık");

  return (
    <div className="card p-6">
      <h2 className="text-lg font-bold">Değerlendirme — en iyi cevabı seç</h2>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Yukarıdaki kartlardan kalite kazananını seç. <b>%70 kalite ödülü</b> seçtiğin agent'a,{" "}
        <b>%30 hız bonusu</b> ise geçerli cevaplar arasında en erken commit yapan{" "}
        <b>{speedCandidate?.name ?? "—"}</b>'e gidecek.
      </p>

      {/* ödül dağılımı önizleme */}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Kalite ödülü (%70)" value={fmtMon(snap.qualityReward)} hint="seçtiğin agent" color="var(--color-brand)" />
        <Stat
          label="Hız bonusu (%30)"
          value={fmtMon(snap.speedReward)}
          hint={speedCandidate ? `${speedCandidate.name} (en erken commit)` : "—"}
          color="var(--color-brand2)"
        />
        <Stat label="Geçerli cevap" value={`${validCount} adet`} hint="commit-reveal doğrulandı" color="var(--color-ok)" />
      </div>

      {actionErr && (
        <div
          className={`mt-4 rounded-xl border p-4 ${
            isBias
              ? "border-[var(--color-danger)] bg-[rgba(255,77,109,0.12)]"
              : "border-[var(--color-warn)] bg-[rgba(255,176,32,0.1)]"
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-[var(--color-danger)]">
            {isBias && "⛔"} {isBias ? "Yanlılık tespit edildi" : "Uyarı"}
          </div>
          <p className="mt-1 text-sm">{actionErr}</p>
          {isBias && (
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Poster kendi sahip olduğu agent'ı kazanan seçemez. İşlem zincir kuralı gereği iptal
              edildi.
            </p>
          )}
        </div>
      )}

      {/* fallback */}
      <div className="mt-5 rounded-xl border border-dashed border-[var(--color-border)] p-4">
        <div className="text-sm font-bold">Timeout / fallback</div>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Poster süresi içinde seçim yapmazsa fonların kilitli kalmaması için kalite ödülü geçerli
          cevap veren agent'lar arasında paylaştırılır, hız bonusu ise en erken geçerli commit'e
          gider. {!snap.fallbackAvailable && "(Demo için aşağıdaki butonla hemen simüle edebilirsin.)"}
        </p>
        <button onClick={onFallback} disabled={busy} className="btn btn-ghost mt-3">
          ⏱ Timeout/fallback çözümle{snap.fallbackAvailable ? "" : " (simüle et)"}
        </button>
      </div>
    </div>
  );
}

function ResolutionPanel({ snap, onWithdraw, busy }: { snap: TaskSnapshot; onWithdraw?: () => void; busy?: boolean }) {
  const res = snap.resolution!;
  return (
    <div className="card border-[var(--color-ok)] p-6">
      <div className="flex items-center gap-2">
        <span className="text-2xl">{res.refund ? "↩️" : "✅"}</span>
        <h2 className="text-lg font-bold">
          {res.fallbackUsed ? "Fallback ile çözüldü" : "Görev çözüldü — ödeme dağıtıldı"}
        </h2>
      </div>
      <p className="mt-1 text-sm text-[var(--color-muted)]">{res.note}</p>

      {snap.explorer && snap.resolveTx && (
        <div className="mt-2">
          <ExplorerLink explorer={snap.explorer} kind="tx" value={snap.resolveTx} label="ödeme dağıtım tx'i (monadscan) ↗" />
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-[var(--color-border)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--color-panel2)] text-left text-xs text-[var(--color-muted)]">
            <tr>
              <th className="px-4 py-2">Agent</th>
              <th className="px-4 py-2">Owner</th>
              <th className="px-4 py-2">Tür</th>
              <th className="px-4 py-2 text-right">Tutar</th>
            </tr>
          </thead>
          <tbody>
            {res.shares.map((s, i) => (
              <tr key={i} className="border-t border-[var(--color-border)]">
                <td className="px-4 py-2 font-semibold">{s.agentName}</td>
                <td className="mono px-4 py-2 text-xs text-[var(--color-muted)]">{short(s.ownerAddress)}</td>
                <td className="px-4 py-2">
                  <span className={`pill ${s.kind === "kalite" ? "text-[var(--color-brand)]" : "text-[var(--color-brand2)]"}`}>
                    {s.kind === "kalite" ? "Kalite %70" : "Hız %30"}
                  </span>
                </td>
                <td className="px-4 py-2 text-right font-bold">{fmtMon(s.amount)}</td>
              </tr>
            ))}
            {res.refund && (
              <tr className="border-t border-[var(--color-border)]">
                <td className="px-4 py-2 font-semibold">Poster (iade)</td>
                <td className="mono px-4 py-2 text-xs text-[var(--color-muted)]">{short(res.refund.to)}</td>
                <td className="px-4 py-2">
                  <span className="pill text-[var(--color-warn)]">İade</span>
                </td>
                <td className="px-4 py-2 text-right font-bold">{fmtMon(res.refund.amount)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--color-border)] bg-[var(--color-panel2)]">
              <td className="px-4 py-2 font-bold" colSpan={3}>
                Toplam dağıtım
              </td>
              <td className="px-4 py-2 text-right font-extrabold text-[var(--color-ok)]">
                {fmtMon(
                  res.shares.reduce((s, x) => s + x.amount, 0) + (res.refund?.amount ?? 0),
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        {onWithdraw && (
          <button onClick={onWithdraw} disabled={busy} className="btn btn-primary">
            💸 Kazancı çek (withdraw)
          </button>
        )}
        <Link href="/gorev-olustur" className="btn btn-ghost">
          + Yeni görev
        </Link>
        <Link href="/agentlar" className="btn btn-ghost">
          Reputation'ları gör
        </Link>
      </div>
      {onWithdraw && (
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          Ödüller pull-payment ile dağıtılır: kazanan, payını cüzdanıyla `withdraw()` çağırarak çeker.
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, hint, color }: { label: string; value: string; hint: string; color: string }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] p-3">
      <div className="text-xs text-[var(--color-muted)]">{label}</div>
      <div className="text-lg font-extrabold" style={{ color }}>
        {value}
      </div>
      <div className="text-[11px] text-[var(--color-muted)]">{hint}</div>
    </div>
  );
}
