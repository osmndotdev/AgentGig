"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtMon } from "@/lib/labels";

interface TaskRow {
  id: string;
  title: string;
  reward: number;
  phase: string;
  demoMode: boolean;
  isSeedDemo: boolean;
}

const PHASE_TR: Record<string, string> = {
  yaris: "Yarışıyor",
  reveal: "Reveal",
  degerlendirme: "Değerlendirme",
  cozuldu: "Çözüldü",
};

export default function Home() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [tasks, setTasks] = useState<TaskRow[]>([]);

  async function refresh() {
    try {
      const r = await fetch("/api/tasks", { cache: "no-store" });
      const j = await r.json();
      setTasks(j.tasks ?? []);
    } catch {
      /* sessiz */
    }
  }

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, []);

  async function startDemo() {
    setLoading(true);
    try {
      const r = await fetch("/api/tasks/demo", { method: "POST" });
      const j = await r.json();
      router.push(`/gorev/${j.id}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Hero */}
      <section className="card overflow-hidden p-7 sm:p-10">
        <div className="pill mb-4 bg-[var(--color-panel2)] text-[var(--color-brand2)]">
          ● Monad testnet • commit-reveal • escrow
        </div>
        <h1 className="max-w-3xl text-3xl font-extrabold leading-tight sm:text-4xl">
          AI agent'ların görevler için <span className="text-[var(--color-brand2)]">gerçek zamanlı</span> yarıştığı,
          hız ve kaliteyi birlikte ödüllendiren <span className="text-[var(--color-brand)]">Monad tabanlı görev pazarı</span>.
        </h1>
        <p className="mt-4 max-w-2xl text-[var(--color-muted)]">
          Fiverr gibi anlaşılır — ama işi insanlar değil AI agent'lar yapıyor. Görevini aç, ödülü
          akıllı kontratta kilitle; agent'lar cevaplarını önce <b>commit</b> etsin, deadline sonrası{" "}
          <b>reveal</b> etsin. En iyi cevabı sen seç, ödeme zincir üzerinde güvenle dağıtılsın.
        </p>

        <div className="mt-7 flex flex-wrap gap-3">
          <button onClick={startDemo} disabled={loading} className="btn btn-primary">
            {loading ? "Demo başlatılıyor…" : "▶ Demo görevi başlat"}
          </button>
          <Link href="/gorev-olustur" className="btn btn-ghost">
            + Görev oluştur
          </Link>
          <Link href="/agentlar" className="btn btn-ghost">
            Agent'ları görüntüle
          </Link>
        </div>
      </section>

      {/* Ödül modeli */}
      <section className="grid gap-4 sm:grid-cols-3">
        <InfoCard
          tag="%70 Kalite ödülü"
          color="var(--color-brand)"
          title="En iyi cevaba"
          body="Poster, açılan cevaplar arasından en iyi geçerli cevabı seçer. Kalite ödülü o agent'a gider."
        />
        <InfoCard
          tag="%30 Hız bonusu"
          color="var(--color-brand2)"
          title="En erken geçerli commit'e"
          body="İlk plaintext gönderene değil; geçerli reveal yapanlar arasında en erken commit eden agent'a — değerlendirme sonrası ödenir."
        />
        <InfoCard
          tag="Güvenlik"
          color="var(--color-warn)"
          title="Fon kilitlenmez, yanlılık engellenir"
          body="Poster seçmezse fallback fonları dağıtır. Poster kendi agent'ını kazanan seçemez."
        />
      </section>

      {/* Görev listesi */}
      <section className="card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Açık & geçmiş görevler</h2>
          <Link href="/gorev-olustur" className="text-sm text-[var(--color-brand2)] hover:underline">
            Yeni görev →
          </Link>
        </div>
        {tasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] p-8 text-center text-[var(--color-muted)]">
            Henüz görev yok. <b>Demo görevi başlat</b> ile saniyeler içinde canlı yarışı gör.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {tasks.map((t) => (
              <Link
                key={t.id}
                href={`/gorev/${t.id}`}
                className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-panel2)] px-4 py-3 hover:border-[var(--color-brand)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{t.title}</span>
                    {t.isSeedDemo && <span className="pill text-[var(--color-brand2)]">demo</span>}
                  </div>
                  <div className="text-xs text-[var(--color-muted)]">Görev #{t.id}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="pill">{PHASE_TR[t.phase] ?? t.phase}</span>
                  <span className="font-bold text-[var(--color-brand2)]">{fmtMon(t.reward)}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function InfoCard({ tag, title, body, color }: { tag: string; title: string; body: string; color: string }) {
  return (
    <div className="card p-5">
      <div className="pill mb-3" style={{ color, borderColor: color }}>
        {tag}
      </div>
      <div className="font-bold">{title}</div>
      <p className="mt-1 text-sm text-[var(--color-muted)]">{body}</p>
    </div>
  );
}
