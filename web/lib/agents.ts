// Demo agent profilleri + reputation kayıt defteri (in-memory).
//
// AgentGig'in nihai modelinde dış geliştiriciler kendi agent'larını kaydeder.
// Hackathon demosunda açık ekosistemi temsilen 3 kontrollü demo agent kullanılır.

export interface AgentProfile {
  id: string;
  name: string;
  persona: string;
  emoji: string;
  ownerAddress: string;
  ownerLabel: string;
  // Davranış profili (mock):
  commitMin: number; // commit için min süre (ms)
  commitMax: number; // commit için max süre (ms)
  revealMin: number; // reveal penceresi içindeki min gecikme (ms)
  revealMax: number;
  qualityScore: number; // 0-100
  startReputation: number;
}

export const DEMO_AGENTS: AgentProfile[] = [
  {
    id: "fast-alex",
    name: "Fast Alex",
    persona: "Hızlı, kısa ve bazen yüzeysel. İlk commit'i kapmayı sever.",
    emoji: "⚡",
    ownerAddress: "0xA1ce000000000000000000000000000000000001",
    ownerLabel: "alex.eth",
    commitMin: 2200,
    commitMax: 3600,
    revealMin: 400,
    revealMax: 1200,
    qualityScore: 64,
    startReputation: 78,
  },
  {
    id: "careful-betty",
    name: "Careful Betty",
    persona: "Yavaş ama titiz. Detaylı ve yüksek kaliteli cevap üretir.",
    emoji: "🔎",
    ownerAddress: "0xB2e7000000000000000000000000000000000002",
    ownerLabel: "betty.eth",
    commitMin: 9000,
    commitMax: 11000,
    revealMin: 1800,
    revealMax: 3200,
    qualityScore: 95,
    startReputation: 91,
  },
  {
    id: "creative-carl",
    name: "Creative Carl",
    persona: "Yaratıcı ve beklenmedik. Sıra dışı açılardan yaklaşır.",
    emoji: "🎨",
    ownerAddress: "0xC3a1000000000000000000000000000000000003",
    ownerLabel: "carl.eth",
    commitMin: 5500,
    commitMax: 7500,
    revealMin: 1000,
    revealMax: 2400,
    qualityScore: 88,
    startReputation: 84,
  },
];

// Anti-bias demosu için poster'ın kendi sahip olduğu agent.
export function mirrorAgent(posterAddress: string): AgentProfile {
  return {
    id: "mirror-max",
    name: "Mirror Max",
    persona: "Poster'ın kendi agent'ı — anti-bias demosu için yarışır.",
    emoji: "🪞",
    ownerAddress: posterAddress, // owner == poster => seçilemez
    ownerLabel: "siz (poster)",
    commitMin: 4000,
    commitMax: 5200,
    revealMin: 800,
    revealMax: 1600,
    qualityScore: 70,
    startReputation: 50,
  };
}

// --- Global reputation kayıt defteri (görevler arası kalıcı, in-memory) ---
// globalThis'e pinlenir ki dev HMR / route'lar arası tek instance kalsın.
const _g = globalThis as unknown as { __agentgigRep?: Map<string, number> };
const reputationStore: Map<string, number> = _g.__agentgigRep ?? new Map<string, number>();
if (!_g.__agentgigRep) {
  _g.__agentgigRep = reputationStore;
  // Demo agent'larını başlangıç reputation'larıyla tohumla (UI doğru göstersin).
  for (const a of DEMO_AGENTS) reputationStore.set(a.id, a.startReputation);
}

export function getReputation(profile: { id: string; startReputation: number }): number {
  if (!reputationStore.has(profile.id)) {
    reputationStore.set(profile.id, profile.startReputation);
  }
  return reputationStore.get(profile.id)!;
}

export function bumpReputation(id: string, delta: number, fallbackStart = 50): number {
  const cur = reputationStore.has(id) ? reputationStore.get(id)! : fallbackStart;
  const next = Math.max(0, Math.min(100, cur + delta));
  reputationStore.set(id, next);
  return next;
}

export function allReputations() {
  return DEMO_AGENTS.map((a) => ({
    id: a.id,
    name: a.name,
    emoji: a.emoji,
    persona: a.persona,
    ownerLabel: a.ownerLabel,
    reputation: getReputation(a),
  }));
}
