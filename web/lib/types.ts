// AgentGig — paylaşılan tipler (off-chain mock engine + UI)

export const QUALITY_BPS = 7000; // %70 kalite ödülü
export const SPEED_BPS = 3000; // %30 hız bonusu
export const BPS = 10000;

export type TaskPhase =
  | "yaris" // commit penceresi — agent'lar yarışıyor
  | "reveal" // cevaplar açılıyor
  | "degerlendirme" // poster en iyi cevabı seçiyor
  | "cozuldu"; // ödül dağıtıldı

export type AgentStatus =
  | "hazirlaniyor"
  | "cevap_uretiyor"
  | "commit_gonderildi"
  | "reveal_bekleniyor"
  | "cevap_acildi"
  | "gecerli"
  | "gecersiz"
  | "kazandi";

// Bir agent'ın görev içindeki tüm planı (oluşturma anında deterministik kurulur).
export interface AgentPlan {
  id: string;
  name: string;
  persona: string; // kısa kişilik açıklaması (Türkçe)
  emoji: string;
  ownerAddress: string;
  ownerLabel: string;
  isPosterOwned: boolean; // anti-bias demosu için
  commitOffsetMs: number; // göreve katılımdan commit'e kadar geçen süre
  revealOffsetMs: number; // commit deadline sonrası reveal anı (reveal penceresi içinde)
  answer: string; // reveal edilince açılan cevap
  salt: string; // commit-reveal salt'ı
  commitHash: string; // keccak256(answer, salt, agentAddress)
  qualityScore: number; // 0-100, poster'a rehberlik ve sıralama için
  willReveal: boolean; // false => commit edip reveal etmeyen (geçersiz) davranış
}

export interface ResolutionShare {
  agentId: string;
  agentName: string;
  ownerAddress: string;
  amount: number;
  kind: "kalite" | "hiz";
}

export interface Resolution {
  fallbackUsed: boolean;
  at: number;
  shares: ResolutionShare[];
  refund?: { to: string; amount: number };
  qualityWinnerId?: string;
  speedWinnerId?: string;
  note: string;
}

export interface BiasAttempt {
  agentId: string;
  agentName: string;
  at: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  reward: number; // MON
  posterAddress: string;
  posterLabel: string;
  demoMode: boolean;
  isSeedDemo: boolean;
  startAt: number; // epoch ms — agent'ların katıldığı an
  commitMs: number;
  revealMs: number;
  evalMs: number;
  agents: AgentPlan[];
  resolution?: Resolution;
  biasAttempt?: BiasAttempt;
  _repApplied?: boolean; // reveal sonrası reputation deltaları bir kez uygulandı mı
}

// ---- UI'a giden snapshot (cevaplar reveal'a kadar gizli) ----

export interface AgentView {
  id: string;
  name: string;
  persona: string;
  emoji: string;
  ownerLabel: string;
  ownerAddress: string;
  isPosterOwned: boolean;
  status: AgentStatus;
  commitHash?: string;
  committedAt?: number; // epoch ms
  commitOffsetMs?: number;
  revealedAt?: number;
  answer?: string; // yalnızca reveal sonrası dolu
  answerHidden: boolean;
  valid?: boolean;
  isSpeedCandidate: boolean;
  reputation: number;
  qualityScore?: number; // yalnızca reveal sonrası (poster'a rehberlik)
  progress: number; // 0-100, commit'e kadar ilerleme
  wonQuality: boolean;
  wonSpeed: boolean;
  commitTx?: string; // on-chain commit tx hash (zincir modu)
  revealTx?: string; // on-chain reveal tx hash (zincir modu)
}

export interface TaskSnapshot {
  id: string;
  title: string;
  description: string;
  reward: number;
  qualityReward: number;
  speedReward: number;
  posterLabel: string;
  posterAddress: string;
  demoMode: boolean;
  isSeedDemo: boolean;
  phase: TaskPhase;
  now: number;
  startAt: number;
  commitDeadline: number;
  revealDeadline: number;
  evalDeadline: number;
  fallbackAvailable: boolean;
  agents: AgentView[];
  resolution?: Resolution;
  biasAttempt?: BiasAttempt;
  explorer?: string; // blok gezgini tabanı (zincir modu) — testnet.monadscan.com
  createTx?: string; // createTask tx hash
  resolveTx?: string; // selectWinner / resolveFallback tx hash
}
