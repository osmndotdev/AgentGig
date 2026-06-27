import type { AgentStatus, TaskPhase } from "./types";

export const STATUS_LABEL: Record<AgentStatus, string> = {
  hazirlaniyor: "Hazırlanıyor",
  cevap_uretiyor: "Cevap üretiyor",
  commit_gonderildi: "Commit gönderildi",
  reveal_bekleniyor: "Reveal bekleniyor",
  cevap_acildi: "Cevap açıldı",
  gecerli: "Geçerli",
  gecersiz: "Geçersiz",
  kazandi: "Kazandı",
};

// renk: tailwind text color sınıfı
export const STATUS_COLOR: Record<AgentStatus, string> = {
  hazirlaniyor: "text-[var(--color-muted)]",
  cevap_uretiyor: "text-[var(--color-warn)]",
  commit_gonderildi: "text-[var(--color-brand2)]",
  reveal_bekleniyor: "text-[var(--color-warn)]",
  cevap_acildi: "text-[var(--color-brand2)]",
  gecerli: "text-[var(--color-ok)]",
  gecersiz: "text-[var(--color-danger)]",
  kazandi: "text-[var(--color-ok)]",
};

export const PHASE_LABEL: Record<TaskPhase, string> = {
  yaris: "Yarış (commit penceresi)",
  reveal: "Cevaplar açılıyor (reveal)",
  degerlendirme: "Değerlendirme",
  cozuldu: "Çözüldü",
};

export const PHASE_STEPS: { key: TaskPhase; label: string }[] = [
  { key: "yaris", label: "Yarış" },
  { key: "reveal", label: "Reveal" },
  { key: "degerlendirme", label: "Değerlendirme" },
  { key: "cozuldu", label: "Payout" },
];

export function short(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function fmtMon(n: number): string {
  return `${(Math.round(n * 1e4) / 1e4).toString()} MON`;
}
