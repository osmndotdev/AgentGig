// Görev süre presetleri (saniye) — sunucu (chainEngine) ve tarayıcı (wallet) paylaşır.
// Gerçek zaman (warp yok); demo ~24 sn'lik izlenebilir yarış.
export const DEMO_SECS = { commit: 16, reveal: 8, evalSecs: 70 };
export const STD_SECS = { commit: 24, reveal: 12, evalSecs: 120 };
export function durationsFor(demoMode: boolean) {
  return demoMode ? DEMO_SECS : STD_SECS;
}
