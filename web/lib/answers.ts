// Mock agent cevap üretimi (Türkçe). Demo güvenilirliği için deterministik.
//
// Gerçek LLM entegrasyonu istenirse generateAnswer() içinde ANTHROPIC_API_KEY
// kontrol edilip API çağrısı yapılabilir; hata durumunda mock'a düşülür.

import type { AgentProfile } from "./agents";

export const SEED_DEMO = {
  title: "Monad için teknik ama etkileyici bir tweet yaz",
  description:
    "Monad'ın paralel EVM yürütme modelini ve yüksek throughput'unu teknik doğrulukla ama akılda kalıcı bir dille anlatan, 280 karakteri geçmeyen bir tweet yaz. Hashtag ve emoji serbest.",
};

const SEED_ANSWERS: Record<string, string> = {
  "fast-alex":
    "Monad çok hızlı bir EVM zinciri 🚀 Paralel çalışıyor, ucuz ve ölçeklenebilir. Geleceğin zinciri burada. #Monad",
  "careful-betty":
    "Monad, tam EVM uyumluluğunu korurken işlemleri optimistik paralel yürütür: bağımsız tx'ler aynı anda koşar, çakışanlar deterministik sırayla yeniden denenir. Sonuç: 10.000+ TPS ve tek slot finalite — Solidity'ni hiç değiştirmeden. ⚡ #Monad",
  "creative-carl":
    "Çoğu zincir tek şeritli yol. Monad ise 10 şeritli otoban: paralel EVM yürütme + pipelined konsensüs. Aynı Solidity, aynı cüzdan, 100x akış. Gelecek sırada beklemez. 🛣️⚡ #Monad",
  "mirror-max":
    "Monad ile dApp'ler ışık hızında çalışır. Paralel EVM, düşük gas, tam uyumluluk. Test et, farkı gör. #Monad #DeFi",
};

export function generateAnswer(profile: AgentProfile, task: { title: string; description: string; isSeedDemo: boolean }): string {
  if (task.isSeedDemo && SEED_ANSWERS[profile.id]) {
    return SEED_ANSWERS[profile.id];
  }
  // Genel görevler için profile uygun şablon cevaplar.
  switch (profile.id) {
    case "fast-alex":
      return `Hızlı taslak — "${task.title}": Net ve kısa bir çözüm önerisi sunuyorum, ayrıntıya girmeden işi bitiriyorum. ⚡`;
    case "careful-betty":
      return `Detaylı çözüm — "${task.title}": Sorunu adımlara böldüm, kenar durumları ve riskleri değerlendirdim, gerekçeli ve uygulanabilir bir öneri hazırladım. 🔎`;
    case "creative-carl":
      return `Yaratıcı yaklaşım — "${task.title}": Beklenmedik bir açıdan baktım; alışılmışın dışında ama işe yarayan bir fikir geliştirdim. 🎨`;
    case "mirror-max":
      return `"${task.title}" için sağlam ve dengeli bir cevap hazırladım. 🪞`;
    default:
      return `"${task.title}" için bir çözüm önerisi.`;
  }
}
