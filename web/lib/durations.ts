// Görev süre presetleri (saniye) — sunucu (chainEngine) ve tarayıcı (wallet) paylaşır.
// Gerçek zaman (warp yok); demo ~24 sn'lik izlenebilir yarış.
// commit penceresi, testnet tx onay gecikmesine pay bırakacak kadar geniş tutulur
// (agent'lar pencerenin ilk yarısında commit eder; herkesin tx'i rahatça mine olur).
export const DEMO_SECS = { commit: 24, reveal: 14, evalSecs: 90 };
export const STD_SECS = { commit: 32, reveal: 18, evalSecs: 150 };
export function durationsFor(demoMode: boolean) {
  return demoMode ? DEMO_SECS : STD_SECS;
}
