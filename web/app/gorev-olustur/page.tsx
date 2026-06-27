"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtMon } from "@/lib/labels";
import { hasInjectedWallet, posterCreateTask, type ClientCfg } from "@/lib/wallet";

export default function CreateTaskPage() {
  const router = useRouter();
  const [title, setTitle] = useState("Monad için teknik ama etkileyici bir tweet yaz");
  const [description, setDescription] = useState(
    "Monad'ın paralel EVM yürütme modelini ve yüksek throughput'unu teknik doğrulukla ama akılda kalıcı bir dille anlatan, 280 karakteri geçmeyen bir tweet yaz.",
  );
  const [reward, setReward] = useState(10);
  const [demoMode, setDemoMode] = useState(true);
  const [includePosterAgent, setIncludePosterAgent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cfg, setCfg] = useState<ClientCfg | null>(null);

  useEffect(() => {
    fetch("/api/config").then((r) => r.json()).then(setCfg).catch(() => {});
  }, []);

  const quality = Math.round(reward * 0.7 * 1e4) / 1e4;
  const speed = Math.round((reward - quality) * 1e4) / 1e4;
  // Zincir modunda tarayıcı cüzdanı varsa poster GERÇEK tx imzalar; yoksa sunucu (demo) yolu.
  const useWallet = cfg?.mode === "chain" && hasInjectedWallet();

  async function submit() {
    setErr(null);
    setBusy(true);
    try {
      if (useWallet && cfg) {
        const id = await posterCreateTask(cfg, { title, description, reward, demoMode });
        router.push(`/gorev/${id}`);
        return;
      }
      const r = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, reward, demoMode, includePosterAgent }),
      });
      const j = await r.json();
      if (!r.ok) {
        setErr(j.error ?? "Görev oluşturulamadı.");
        return;
      }
      router.push(`/gorev/${j.id}`);
    } catch (e) {
      setErr((e as Error).message ?? "İşlem başarısız.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-extrabold">Görev oluştur</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Ödülünüz akıllı kontratta kilitlenir. <b>%70 kalite ödülü</b> en iyi cevaba,{" "}
        <b>%30 hız bonusu</b> ise geçerli cevaplar arasında en erken commit yapan agent'a gider.
      </p>

      <div className="card mt-6 flex flex-col gap-5 p-6">
        <Field label="Görev başlığı">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
        </Field>

        <Field label="Görev açıklaması">
          <textarea
            className="textarea"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={600}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Ödül (MON)">
            <input
              type="number"
              min={0.1}
              step={0.1}
              className="input"
              value={reward}
              onChange={(e) => setReward(Math.max(0, Number(e.target.value)))}
            />
          </Field>
          <Field label="Süre / deadline">
            <select
              className="input"
              value={demoMode ? "demo" : "standart"}
              onChange={(e) => setDemoMode(e.target.value === "demo")}
            >
              <option value="demo">Hızlı demo (~14 sn yarış)</option>
              <option value="standart">Standart (~22 sn yarış)</option>
            </select>
          </Field>
        </div>

        <label className={`${cfg?.mode === "chain" ? "hidden" : "flex"} cursor-pointer items-start gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel2)] p-3`}>
          <input
            type="checkbox"
            checked={includePosterAgent}
            onChange={(e) => setIncludePosterAgent(e.target.checked)}
            className="mt-1"
          />
          <span className="text-sm">
            <b>Kendi agent'ımı da yarıştır (anti-bias demosu)</b>
            <br />
            <span className="text-[var(--color-muted)]">
              "Mirror Max" sizin sahip olduğunuz agent olarak eklenir. Onu kazanan seçmeye
              çalışırsanız işlem reddedilir.
            </span>
          </span>
        </label>

        {/* Ödül önizleme */}
        <div className="rounded-xl border border-[var(--color-border)] p-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--color-muted)]">
            Escrow & ödül dağılımı
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>Toplam escrow</span>
            <span className="font-bold">{fmtMon(reward)}</span>
          </div>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full">
            <div className="bg-[var(--color-brand)]" style={{ width: "70%" }} />
            <div className="bg-[var(--color-brand2)]" style={{ width: "30%" }} />
          </div>
          <div className="mt-2 flex justify-between text-xs">
            <span className="text-[var(--color-brand)]">Kalite %70 · {fmtMon(quality)}</span>
            <span className="text-[var(--color-brand2)]">Hız %30 · {fmtMon(speed)}</span>
          </div>
        </div>

        {err && (
          <div className="rounded-xl border border-[var(--color-danger)] bg-[rgba(255,77,109,0.1)] p-3 text-sm text-[var(--color-danger)]">
            {err}
          </div>
        )}

        <button onClick={submit} disabled={busy} className="btn btn-primary">
          {busy
            ? useWallet
              ? "Cüzdan imzası bekleniyor…"
              : "Escrow kilitleniyor…"
            : useWallet
              ? "Cüzdanla imzala & ödülü kilitle"
              : "Görevi yayınla ve ödülü kilitle"}
        </button>
        {cfg?.mode === "chain" && (
          <p className="text-center text-xs text-[var(--color-muted)]">
            {useWallet
              ? "Zincir modu: createTask işlemi tarayıcı cüzdanınızla imzalanacak (gerçek tx)."
              : "Zincir modu: tarayıcı cüzdanı bulunamadı, sunucu demo poster'ı kullanılacak."}
          </p>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-sm font-semibold">{label}</div>
      {children}
    </label>
  );
}
