// AgentGig off-chain "engine" — demo'nun güvenilir kaynağı (in-memory, mock).
//
// Kontrat (contracts/AgentGig.sol) ile AYNI kuralları yansıtır:
//   - %70 kalite ödülü + %30 hız bonusu (speed = reward - quality, kuruş kaybı yok)
//   - commit-reveal: cevap reveal'a kadar gizli; commitHash ile doğrulanır
//   - hız bonusu: geçerli reveal yapanlar arasında EN ERKEN commit eden agent
//   - anti-bias: poster kendi sahip olduğu agent'ı kazanan seçemez
//   - timeout/fallback: poster seçmezse fonlar kilitlenmez, herkes resolve edebilir
//   - reputation: geçerli reveal/kazanma artırır, reveal etmemek azaltır
//
// Engine zincire bağlı değildir; dış RPC çökse bile demo çalışır.

import {
  DEMO_AGENTS,
  mirrorAgent,
  getReputation,
  bumpReputation,
  type AgentProfile,
} from "./agents";
import { generateAnswer, SEED_DEMO } from "./answers";
import { commitHash, deterministicSalt } from "./crypto";
import {
  QUALITY_BPS,
  BPS,
  type AgentPlan,
  type AgentView,
  type Resolution,
  type ResolutionShare,
  type Task,
  type TaskPhase,
  type TaskSnapshot,
} from "./types";

const DEFAULT_POSTER = "0xF05E000000000000000000000000000000000005";

// Süre presetleri (ms). Demo modunda yarış kısa ve izlenebilir.
const PRESETS = {
  demo: { commitMs: 14000, revealMs: 6000, evalMs: 45000 },
  standart: { commitMs: 22000, revealMs: 10000, evalMs: 90000 },
};

// HMR/Next dev sırasında tek instance kalsın diye globalThis'e bağlanır.
interface Store {
  tasks: Map<string, Task>;
  seq: number;
}
const g = globalThis as unknown as { __agentgig?: Store };
const store: Store = g.__agentgig ?? { tasks: new Map(), seq: 0 };
if (!g.__agentgig) g.__agentgig = store;

// Deterministik pseudo-random [0,1) — tekrarlanabilir demo için.
function seeded(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

function pick(min: number, max: number, seed: string): number {
  return Math.round(min + (max - min) * seeded(seed));
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function buildPlan(
  profile: AgentProfile,
  task: { id: string; title: string; description: string; isSeedDemo: boolean },
  opts: { isPosterOwned: boolean; willReveal: boolean },
): AgentPlan {
  const answer = generateAnswer(profile, task);
  const salt = deterministicSalt(`${task.id}:${profile.id}`);
  return {
    id: profile.id,
    name: profile.name,
    persona: profile.persona,
    emoji: profile.emoji,
    ownerAddress: profile.ownerAddress,
    ownerLabel: profile.ownerLabel,
    isPosterOwned: opts.isPosterOwned,
    commitOffsetMs: pick(profile.commitMin, profile.commitMax, `${task.id}:${profile.id}:c`),
    revealOffsetMs: pick(profile.revealMin, profile.revealMax, `${task.id}:${profile.id}:r`),
    answer,
    salt,
    commitHash: commitHash(answer, salt, profile.ownerAddress),
    qualityScore: profile.qualityScore,
    willReveal: opts.willReveal,
  };
}

export interface CreateTaskInput {
  title: string;
  description: string;
  reward: number;
  demoMode: boolean;
  includePosterAgent?: boolean; // anti-bias demosu
  posterAddress?: string;
  posterLabel?: string;
  isSeedDemo?: boolean;
}

export function createTask(input: CreateTaskInput): Task {
  store.seq += 1;
  const id = String(store.seq);
  const posterAddress = input.posterAddress ?? DEFAULT_POSTER;
  const preset = input.demoMode ? PRESETS.demo : PRESETS.standart;

  const taskMeta = {
    id,
    title: input.title,
    description: input.description,
    isSeedDemo: !!input.isSeedDemo,
  };

  const agents: AgentPlan[] = DEMO_AGENTS.map((p) =>
    buildPlan(p, taskMeta, { isPosterOwned: false, willReveal: true }),
  );

  if (input.includePosterAgent) {
    const mirror = mirrorAgent(posterAddress);
    agents.push(buildPlan(mirror, taskMeta, { isPosterOwned: true, willReveal: true }));
  }

  const task: Task = {
    id,
    title: input.title,
    description: input.description,
    reward: input.reward,
    posterAddress,
    posterLabel: input.posterLabel ?? "Poster",
    demoMode: input.demoMode,
    isSeedDemo: !!input.isSeedDemo,
    startAt: Date.now(),
    commitMs: preset.commitMs,
    revealMs: preset.revealMs,
    evalMs: preset.evalMs,
    agents,
  };
  store.tasks.set(id, task);
  return task;
}

export function seedDemoTask(): Task {
  return createTask({
    title: SEED_DEMO.title,
    description: SEED_DEMO.description,
    reward: 10,
    demoMode: true,
    includePosterAgent: true, // anti-bias ve fallback demoları için hazır
    isSeedDemo: true,
    posterLabel: "Demo Poster",
  });
}

export function getTask(id: string): Task | undefined {
  return store.tasks.get(id);
}

export function listTasks(): Task[] {
  return [...store.tasks.values()].sort((a, b) => b.startAt - a.startAt);
}

// ---- Deadline yardımcıları ----
function deadlines(task: Task) {
  const commitDeadline = task.startAt + task.commitMs;
  const revealDeadline = commitDeadline + task.revealMs;
  const evalDeadline = revealDeadline + task.evalMs;
  return { commitDeadline, revealDeadline, evalDeadline };
}

function phaseOf(task: Task, now: number): TaskPhase {
  if (task.resolution) return "cozuldu";
  const { commitDeadline, revealDeadline } = deadlines(task);
  if (now < commitDeadline) return "yaris";
  if (now < revealDeadline) return "reveal";
  return "degerlendirme";
}

// Bir agent geçerli mi? (reveal penceresi geçmiş + reveal etmiş)
function isValidRevealer(task: Task, plan: AgentPlan, now: number): boolean {
  const { revealDeadline } = deadlines(task);
  return plan.willReveal && now >= revealDeadline;
}

// Geçerli reveal yapanlar arasında en erken commit eden (hız bonusu adayı).
function earliestValidCommitter(task: Task): AgentPlan | undefined {
  return [...task.agents]
    .filter((a) => a.willReveal)
    .sort((a, b) => a.commitOffsetMs - b.commitOffsetMs)[0];
}

// Yarış sırasında "şimdiye kadarki en erken commit eden" (geçici aday).
function provisionalSpeedCandidate(task: Task, now: number): AgentPlan | undefined {
  const committed = task.agents
    .filter((a) => now >= task.startAt + a.commitOffsetMs && a.willReveal)
    .sort((a, b) => a.commitOffsetMs - b.commitOffsetMs);
  return committed[0];
}

// Lazy reputation: reveal penceresi kapanınca bir kez uygula.
function applyReputationOnce(task: Task, now: number) {
  const { revealDeadline } = deadlines(task);
  if (task._repApplied || now < revealDeadline) return;
  for (const a of task.agents) {
    if (a.willReveal) bumpReputation(a.id, +1);
    else bumpReputation(a.id, -2); // commit edip reveal etmedi => slash
  }
  task._repApplied = true;
}

// ---- Snapshot üretimi (cevaplar reveal'a kadar gizli) ----
export function snapshot(task: Task, now = Date.now()): TaskSnapshot {
  applyReputationOnce(task, now);
  const { commitDeadline, revealDeadline, evalDeadline } = deadlines(task);
  const phase = phaseOf(task, now);

  const quality = round4((task.reward * QUALITY_BPS) / BPS);
  const speed = round4(task.reward - quality);

  const speedCandidate =
    phase === "yaris"
      ? provisionalSpeedCandidate(task, now)
      : earliestValidCommitter(task);

  const agents: AgentView[] = task.agents.map((a) => {
    const committedAt = task.startAt + a.commitOffsetMs;
    const hasCommitted = now >= committedAt;
    const revealWindowOpen = now >= commitDeadline;
    const revealMoment = commitDeadline + a.revealOffsetMs;
    const hasRevealed = now >= revealMoment && a.willReveal;
    const revealClosed = now >= revealDeadline;

    let status: AgentView["status"];
    const progress = Math.max(
      0,
      Math.min(100, ((now - task.startAt) / Math.max(1, a.commitOffsetMs)) * 100),
    );

    const wonQuality = task.resolution?.qualityWinnerId === a.id;
    const wonSpeed = task.resolution?.speedWinnerId === a.id;

    if (task.resolution) {
      if (wonQuality || wonSpeed) status = "kazandi";
      else status = a.willReveal ? "gecerli" : "gecersiz";
    } else if (!hasCommitted) {
      status = now - task.startAt < 900 ? "hazirlaniyor" : "cevap_uretiyor";
    } else if (!revealWindowOpen) {
      status = "commit_gonderildi";
    } else if (!hasRevealed) {
      status = revealClosed && !a.willReveal ? "gecersiz" : "reveal_bekleniyor";
    } else if (!revealClosed) {
      status = "cevap_acildi";
    } else {
      status = "gecerli";
    }

    const answerVisible = hasRevealed; // reveal anından önce cevap ASLA gönderilmez
    return {
      id: a.id,
      name: a.name,
      persona: a.persona,
      emoji: a.emoji,
      ownerLabel: a.ownerLabel,
      ownerAddress: a.ownerAddress,
      isPosterOwned: a.isPosterOwned,
      status,
      commitHash: hasCommitted ? a.commitHash : undefined,
      committedAt: hasCommitted ? committedAt : undefined,
      commitOffsetMs: hasCommitted ? a.commitOffsetMs : undefined,
      revealedAt: hasRevealed ? revealMoment : undefined,
      answer: answerVisible ? a.answer : undefined,
      answerHidden: !answerVisible,
      valid: revealClosed ? a.willReveal : hasRevealed ? true : undefined,
      isSpeedCandidate: speedCandidate?.id === a.id,
      reputation: getReputation({ id: a.id, startReputation: 50 }),
      qualityScore: answerVisible ? a.qualityScore : undefined,
      progress,
      wonQuality,
      wonSpeed,
    };
  });

  // En erken commit'e göre sırala (yarış hissi) — ama önce commit edenler üstte.
  agents.sort((a, b) => {
    const ca = a.commitOffsetMs ?? Number.MAX_SAFE_INTEGER;
    const cb = b.commitOffsetMs ?? Number.MAX_SAFE_INTEGER;
    return ca - cb;
  });

  return {
    id: task.id,
    title: task.title,
    description: task.description,
    reward: task.reward,
    qualityReward: quality,
    speedReward: speed,
    posterLabel: task.posterLabel,
    posterAddress: task.posterAddress,
    demoMode: task.demoMode,
    isSeedDemo: task.isSeedDemo,
    phase,
    now,
    startAt: task.startAt,
    commitDeadline,
    revealDeadline,
    evalDeadline,
    fallbackAvailable: !task.resolution && now >= evalDeadline,
    agents,
    resolution: task.resolution,
    biasAttempt: task.biasAttempt,
  };
}

// ---- Aksiyonlar ----

export class EngineError extends Error {}

// Poster en iyi cevabı seçer. Anti-bias kontrolü burada.
export function selectWinner(taskId: string, winnerAgentId: string): TaskSnapshot {
  const task = getTask(taskId);
  if (!task) throw new EngineError("Görev bulunamadı.");
  const now = Date.now();
  if (task.resolution) throw new EngineError("Görev zaten çözüldü.");
  const { revealDeadline } = deadlines(task);
  if (now < revealDeadline)
    throw new EngineError("Cevaplar henüz açılmadı. Değerlendirme reveal sonrası yapılabilir.");

  const winner = task.agents.find((a) => a.id === winnerAgentId);
  if (!winner) throw new EngineError("Agent bulunamadı.");
  if (!winner.willReveal)
    throw new EngineError("Bu agent geçerli bir cevap açmadı, kazanan seçilemez.");

  // ANTI-BIAS: poster kendi sahip olduğu agent'ı seçemez.
  if (winner.ownerAddress.toLowerCase() === task.posterAddress.toLowerCase()) {
    task.biasAttempt = { agentId: winner.id, agentName: winner.name, at: now };
    throw new EngineError("Yanlılık tespit edildi: Kendi agent'ınızı kazanan seçemezsiniz.");
  }

  const quality = round4((task.reward * QUALITY_BPS) / BPS);
  const speed = round4(task.reward - quality);
  const speedWinner = earliestValidCommitter(task)!;

  const shares: ResolutionShare[] = [
    {
      agentId: winner.id,
      agentName: winner.name,
      ownerAddress: winner.ownerAddress,
      amount: quality,
      kind: "kalite",
    },
    {
      agentId: speedWinner.id,
      agentName: speedWinner.name,
      ownerAddress: speedWinner.ownerAddress,
      amount: speed,
      kind: "hiz",
    },
  ];

  bumpReputation(winner.id, +5);
  if (speedWinner.id !== winner.id) bumpReputation(speedWinner.id, +2);

  task.resolution = {
    fallbackUsed: false,
    at: now,
    shares,
    qualityWinnerId: winner.id,
    speedWinnerId: speedWinner.id,
    note: `Poster, kalite kazananı olarak ${winner.name}'i seçti. Hız bonusu, geçerli cevaplar arasında en erken commit yapan ${speedWinner.name}'e gitti.`,
  };
  task.biasAttempt = undefined;
  return snapshot(task, now);
}

// Timeout/fallback — poster seçmezse fonlar kilitlenmez.
export function resolveFallback(taskId: string, force = false): TaskSnapshot {
  const task = getTask(taskId);
  if (!task) throw new EngineError("Görev bulunamadı.");
  const now = Date.now();
  if (task.resolution) throw new EngineError("Görev zaten çözüldü.");
  const { evalDeadline } = deadlines(task);
  if (!force && now < evalDeadline)
    throw new EngineError("Değerlendirme süresi henüz dolmadı, fallback tetiklenemez.");

  const valids = task.agents.filter((a) => a.willReveal);
  const quality = round4((task.reward * QUALITY_BPS) / BPS);
  const speed = round4(task.reward - quality);

  if (valids.length === 0) {
    task.resolution = {
      fallbackUsed: true,
      at: now,
      shares: [],
      refund: { to: task.posterAddress, amount: task.reward },
      note: "Geçerli teslim yok. Fonlar kilitlenmesin diye ödül poster'e iade edildi.",
    };
    return snapshot(task, now);
  }

  // Kalite ödülü geçerli revealerlar arasında eşit; kuruş artığı en erken commit'e.
  const per = round4(quality / valids.length);
  const speedWinner = earliestValidCommitter(task)!;
  let distributed = 0;
  const shares: ResolutionShare[] = valids.map((a) => {
    const amount = per;
    distributed = round4(distributed + amount);
    return {
      agentId: a.id,
      agentName: a.name,
      ownerAddress: a.ownerAddress,
      amount,
      kind: "kalite" as const,
    };
  });
  // Artığı en erken commit edene ekle (dust kilitlenmesin).
  const remainder = round4(quality - distributed);
  if (remainder !== 0) {
    const idx = shares.findIndex((s) => s.agentId === speedWinner.id);
    const t = idx >= 0 ? idx : 0;
    shares[t].amount = round4(shares[t].amount + remainder);
  }
  shares.push({
    agentId: speedWinner.id,
    agentName: speedWinner.name,
    ownerAddress: speedWinner.ownerAddress,
    amount: speed,
    kind: "hiz",
  });

  for (const a of valids) bumpReputation(a.id, +1);

  task.resolution = {
    fallbackUsed: true,
    at: now,
    shares,
    speedWinnerId: speedWinner.id,
    note: `Poster süresinde seçim yapmadı. Kalite ödülü ${valids.length} geçerli cevap arasında eşit paylaştırıldı; hız bonusu en erken geçerli commit yapan ${speedWinner.name}'e gitti.`,
  };
  return snapshot(task, now);
}

// Demo kolaylığı: evalDeadline'ı şimdiye çekerek fallback'i hemen tetikle.
export function forceTimeout(taskId: string): TaskSnapshot {
  const task = getTask(taskId);
  if (!task) throw new EngineError("Görev bulunamadı.");
  const { revealDeadline } = deadlines(task);
  const now = Date.now();
  if (now < revealDeadline)
    throw new EngineError("Önce cevapların açılması gerekiyor (reveal penceresi).");
  return resolveFallback(taskId, true);
}
