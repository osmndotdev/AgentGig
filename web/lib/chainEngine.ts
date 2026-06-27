// On-chain "engine" — AgentGig.sol'u canlı kaynak olarak kullanır (anvil / Monad testnet).
// UI ile aynı TaskSnapshot şeklini üretir; durumu zincirden okur.
//
// Tasarım:
//   - Agent'lar SUNUCU tarafında otonom çalışır (kendi cüzdanları). Bir bot insandan
//     imza bekleyemez; agent runner commit/reveal tx'lerini zamanlayıp gönderir.
//   - Poster'ın anlamlı aksiyonları (createTask/escrow, selectWinner, withdraw) tarayıcı
//     cüzdanıyla imzalanır. Headless test için opsiyonel AGENTGIG_POSTER_KEY kullanılır.
//   - Görev başlığı/açıklaması zincirde tutulmaz; sunucu bunları taskId bazında saklar.

import { formatEther, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ABI, chainConfig, isChainMode, publicClient, walletFor, explorerTx } from "./chain";
import { DEMO_AGENTS } from "./agents";
import { generateAnswer, SEED_DEMO } from "./answers";
import { generateAnswerLLM, realAgentsEnabled } from "./llm";
import { commitHash as mkCommitHash, deterministicSalt } from "./crypto";
import { QUALITY_BPS, BPS, type AgentView, type Resolution, type ResolutionShare, type TaskSnapshot, type TaskPhase } from "./types";
import { DEMO_SECS as DEMO, STD_SECS as STD } from "./durations";

// Agent profilini zincir adresine bağlar (kendi sahibi).
interface ChainAgent {
  id: string;
  name: string;
  persona: string;
  emoji: string;
  key: Hex;
  address: Address;
  commitFrac: number; // commit penceresinin hangi kesrinde commit eder
  revealDelaySec: number; // commitDeadline sonrası reveal gecikmesi
  qualityScore: number;
}

let _agents: ChainAgent[] | null = null;
function agents(): ChainAgent[] {
  if (_agents) return _agents;
  const keys = chainConfig().agentKeys;
  // commit penceresinin ilk yarısında commit ederler → herkesin tx'i rahat mine olur.
  const fracs = [0.12, 0.42, 0.27]; // Alex erken, Betty geç, Carl orta
  const reveals = [2, 5, 3];
  _agents = keys.slice(0, 3).map((key, i) => {
    const p = DEMO_AGENTS[i];
    return {
      id: p.id,
      name: p.name,
      persona: p.persona,
      emoji: p.emoji,
      key,
      address: privateKeyToAccount(key).address,
      commitFrac: fracs[i] ?? 0.3,
      revealDelaySec: reveals[i] ?? 3,
      qualityScore: p.qualityScore,
    };
  });
  return _agents;
}

// ---- Off-chain metadata (zincirde tutulmayan başlık/açıklama) ----
interface Meta {
  title: string;
  description: string;
  isSeedDemo: boolean;
  demoMode: boolean;
  posterLabel: string;
}
interface ResHint { qualityWinnerId?: string; fallbackUsed: boolean }
// taskId bazında tx hash'leri (monadscan linkleri için).
interface TaskTx { create?: string; resolve?: string; commits: Record<string, string>; reveals: Record<string, string> }
const g = globalThis as unknown as {
  __agentgigChain?: {
    meta: Map<string, Meta>; runners: Set<string>; registered: boolean;
    resHints: Map<string, ResHint>; txs: Map<string, TaskTx>;
  };
};
const mem = (g.__agentgigChain ??= { meta: new Map(), runners: new Set(), registered: false, resHints: new Map(), txs: new Map() });
// HMR güvenliği: global nesne yeni alanlar eklenmeden önce oluştuysa backfill et.
mem.meta ??= new Map();
mem.runners ??= new Set();
mem.resHints ??= new Map();
mem.txs ??= new Map();

function taskTx(taskId: string): TaskTx {
  let t = mem.txs.get(taskId);
  if (!t) { t = { commits: {}, reveals: {} }; mem.txs.set(taskId, t); }
  return t;
}

// ---- Zincir okuma yardımcıları ----
const addr = () => chainConfig().address;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Gevşek tipli okuma sarmalayıcı + RPC retry (public testnet RPC'leri ara sıra hata verir).
async function read(functionName: string, args: readonly unknown[] = []): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await (publicClient().readContract as any)({ address: addr(), abi: ABI, functionName, args });
    } catch (e) {
      last = e;
      await sleep(250 * (i + 1));
    }
  }
  throw last;
}

// Tx makbuzunu toleranslı bekle: public RPC waitForReceipt'i flaky olabilir; başarısızsa
// getTransactionReceipt ile birkaç kez poll et, yine de gelmezse best-effort devam et.
async function confirm(hash: Hex): Promise<void> {
  try {
    await publicClient().waitForTransactionReceipt({ hash, timeout: 30_000 });
    return;
  } catch {
    /* polling fallback */
  }
  for (let i = 0; i < 12; i++) {
    try {
      const rc = await publicClient().getTransactionReceipt({ hash });
      if (rc) return;
    } catch {
      /* henüz değil */
    }
    await sleep(1000);
  }
}

async function ensureRegistered() {
  if (mem.registered) return;
  for (const a of agents()) {
    const owner = (await read("agentOwner", [a.address])) as Address;
    if (owner === "0x0000000000000000000000000000000000000000") {
      const hash = await walletFor(a.key).writeContract({
        address: addr(), abi: ABI, functionName: "registerAgent", args: [a.address], account: privateKeyToAccount(a.key), chain: undefined,
      });
      await confirm(hash);
    }
  }
  mem.registered = true;
}

function salt(taskId: string, agentId: string) {
  return deterministicSalt(`${taskId}:${agentId}`);
}

// Cevabı commit'ten ÖNCE üretir: OPENROUTER_API_KEY varsa gerçek LLM, hata/timeout'ta
// deterministik mock'a düşer. Aynı cevap hem commit (hash) hem reveal'da kullanılır.
async function resolveAnswer(a: ChainAgent, meta: Meta): Promise<string> {
  const profile = { ...DEMO_AGENTS.find((p) => p.id === a.id)!, ownerAddress: a.address };
  const taskMeta = { title: meta.title, description: meta.description, isSeedDemo: meta.isSeedDemo };
  if (realAgentsEnabled()) {
    try {
      return await generateAnswerLLM(profile, taskMeta, 10_000);
    } catch (e) {
      console.warn(`[llm] ${a.id} → mock fallback:`, (e as Error).message?.slice(0, 100));
    }
  }
  return generateAnswer(profile, taskMeta);
}

// ---- Agent runner: commit + reveal tx'lerini zamanlar ----
async function startRunner(taskId: string) {
  if (mem.runners.has(taskId)) return;
  mem.runners.add(taskId);
  await ensureRegistered();
  const meta = mem.meta.get(taskId)!;

  const task = (await read("tasks", [BigInt(taskId)])) as readonly [Address, bigint, bigint, bigint, bigint, number, boolean];
  const commitDeadline = Number(task[2]) * 1000;
  const revealDeadline = Number(task[3]) * 1000;

  // Cevapları commit ÖNCESİ paralel üret (LLM gecikmesi pencereyi yemesin diye burada beklenir).
  const list = agents();
  const answers = await Promise.all(list.map((a) => resolveAnswer(a, meta)));

  // Zamanlamayı cevaplar hazır olduktan SONRA hesapla.
  const now = Date.now();
  const commitWindow = Math.max(2000, commitDeadline - now);

  list.forEach((a, i) => {
    const ans = answers[i];
    const s = salt(taskId, a.id);
    const ch = mkCommitHash(ans, s, a.address) as Hex;

    const commitAt = now + Math.max(800, commitWindow * a.commitFrac);
    const revealAt = commitDeadline + a.revealDelaySec * 1000;

    setTimeout(() => void sendCommit(taskId, a, ch, commitDeadline), Math.max(0, commitAt - Date.now()));
    setTimeout(() => void sendReveal(taskId, a, ans, s, commitDeadline, revealDeadline), Math.max(0, revealAt - Date.now()));
  });
}

async function readSub(taskId: string, agent: Address) {
  return (await read("submissions", [BigInt(taskId), agent])) as readonly [Hex, bigint, bigint, boolean, boolean];
}

// Commit'i pencere kapanana kadar TEKRAR DENEYEREK gönderir (testnet RPC flaky olabilir;
// bir agent'ın commit'i kaybolursa demo bozulmasın). Zincir state'inden teyit eder.
async function sendCommit(taskId: string, a: ChainAgent, ch: Hex, commitDeadline: number) {
  while (Date.now() < commitDeadline - 3000) {
    try {
      if ((await readSub(taskId, a.address))[1] !== 0n) return; // commit landed
      const hash = await walletFor(a.key).writeContract({
        address: addr(), abi: ABI, functionName: "commit", args: [BigInt(taskId), a.address, ch], account: privateKeyToAccount(a.key), chain: undefined,
      });
      taskTx(taskId).commits[a.id] = hash;
      await confirm(hash);
      if ((await readSub(taskId, a.address))[1] !== 0n) return; // teyit
    } catch (e) {
      console.warn(`[runner] commit ${a.id} #${taskId} retry:`, (e as Error).message?.slice(0, 80));
    }
    await sleep(1500);
  }
}

// Reveal'i (commitDeadline, revealDeadline] penceresinde tekrar deneyerek gönderir.
async function sendReveal(taskId: string, a: ChainAgent, answer: string, s: Hex, commitDeadline: number, revealDeadline: number) {
  // commit penceresinin tam kapanmasını bekle (reveal yalnızca > commitDeadline kabul edilir).
  while (Date.now() <= commitDeadline + 500) await sleep(500);
  while (Date.now() < revealDeadline - 2500) {
    try {
      const sub = await readSub(taskId, a.address);
      if (sub[1] === 0n) { await sleep(1500); continue; } // commit yok → bekle
      if (sub[3]) return; // zaten reveal
      const hash = await walletFor(a.key).writeContract({
        address: addr(), abi: ABI, functionName: "reveal", args: [BigInt(taskId), a.address, answer, s], account: privateKeyToAccount(a.key), chain: undefined,
      });
      taskTx(taskId).reveals[a.id] = hash;
      await confirm(hash);
      if ((await readSub(taskId, a.address))[3]) return; // teyit
    } catch (e) {
      console.warn(`[runner] reveal ${a.id} #${taskId} retry:`, (e as Error).message?.slice(0, 80));
    }
    await sleep(1500);
  }
}

// ---- Public API ----

export interface ChainCreateInput {
  title: string;
  description: string;
  reward: number;
  demoMode: boolean;
}

// Headless/demo: sunucu posterKey ile createTask gönderir. (Tarayıcı akışı activate kullanır.)
export async function chainCreateTask(input: ChainCreateInput): Promise<string> {
  const cfg = chainConfig();
  if (!cfg.posterKey) throw new Error("AGENTGIG_POSTER_KEY tanımlı değil (headless createTask için gerekli).");
  const d = input.demoMode ? DEMO : STD;
  const account = privateKeyToAccount(cfg.posterKey);
  const hash = await walletFor(cfg.posterKey).writeContract({
    address: addr(), abi: ABI, functionName: "createTask",
    args: [BigInt(d.commit), BigInt(d.reveal), BigInt(d.evalSecs)],
    value: parseEther(String(input.reward)), account, chain: undefined,
  });
  await confirm(hash);
  // taskId = nextTaskId - 1
  const next = (await read("nextTaskId")) as bigint;
  const taskId = String(next - 1n);
  taskTx(taskId).create = hash;
  registerMeta(taskId, { title: input.title, description: input.description, isSeedDemo: input.title === SEED_DEMO.title, demoMode: input.demoMode, posterLabel: "Demo Poster" });
  // Fire-and-forget: LLM cevap üretimi createTask yanıtını bloklamasın.
  void startRunner(taskId).catch((e) => console.warn(`[runner] start #${taskId}:`, (e as Error).message?.slice(0, 100)));
  return taskId;
}

// Tarayıcı akışı: client createTask'i imzaladı; sunucuya metadata + activate bildirir.
export function registerMeta(taskId: string, meta: Meta) {
  mem.meta.set(taskId, meta);
}
export async function chainActivate(taskId: string, meta: Meta) {
  registerMeta(taskId, meta);
  void startRunner(taskId).catch((e) => console.warn(`[runner] start #${taskId}:`, (e as Error).message?.slice(0, 100)));
}

// Görevin zincirde gerçekten resolved olmasını bekler (state okuması; makbuzdan daha sağlam).
async function waitResolved(taskId: string, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const t = (await read("tasks", [BigInt(taskId)])) as readonly [Address, bigint, bigint, bigint, bigint, number, boolean];
    if (t[6]) return true; // resolved
    await sleep(1500);
  }
  return false;
}

export async function chainSelectWinner(taskId: string, agentId: string): Promise<void> {
  const cfg = chainConfig();
  if (!cfg.posterKey) throw new Error("Bu uçtan (headless) seçim için AGENTGIG_POSTER_KEY gerekli. Tarayıcı cüzdanıyla deneyin.");
  const a = agents().find((x) => x.id === agentId);
  if (!a) throw new Error("Agent bulunamadı.");
  const account = privateKeyToAccount(cfg.posterKey);
  // writeContract anti-bias / already-resolved gibi revert'lerde BURADA fırlatır (ipucu kurulmaz).
  const hash = await walletFor(cfg.posterKey).writeContract({
    address: addr(), abi: ABI, functionName: "selectWinner", args: [BigInt(taskId), a.address], account, chain: undefined,
  });
  taskTx(taskId).resolve = hash;
  await confirm(hash);
  // SOUNDNESS: çözümleme ipucunu YALNIZCA görev zincirde gerçekten resolved olduysa kur.
  // Böylece başarısız (gas vb.) bir select sonrası gelen fallback yanlış dağılım göstermez.
  if (!(await waitResolved(taskId, 30_000))) {
    throw new Error("selectWinner zincirde onaylanamadı (revert/yetersiz gas/RPC). Lütfen tekrar deneyin.");
  }
  mem.resHints.set(taskId, { qualityWinnerId: agentId, fallbackUsed: false });
}

export async function chainResolveFallback(taskId: string): Promise<void> {
  // Herhangi biri tetikleyebilir — agent[0] cüzdanını kullanırız.
  const key = chainConfig().posterKey ?? chainConfig().agentKeys[0];
  const account = privateKeyToAccount(key);
  const hash = await walletFor(key).writeContract({
    address: addr(), abi: ABI, functionName: "resolveFallback", args: [BigInt(taskId)], account, chain: undefined,
  });
  taskTx(taskId).resolve = hash;
  await confirm(hash);
  if (!(await waitResolved(taskId, 30_000))) {
    throw new Error("resolveFallback zincirde onaylanamadı (RPC). Lütfen tekrar deneyin.");
  }
  mem.resHints.set(taskId, { fallbackUsed: true });
}

// ---- Snapshot (zincirden) ----
const ZERO = "0x0000000000000000000000000000000000000000";

export async function chainSnapshot(taskId: string): Promise<TaskSnapshot | null> {
  const task = (await read("tasks", [BigInt(taskId)])) as readonly [Address, bigint, bigint, bigint, bigint, number, boolean];
  const poster = task[0];
  if (poster === ZERO) return null;

  const reward = Number(formatEther(task[1]));
  const commitDeadline = Number(task[2]) * 1000;
  const revealDeadline = Number(task[3]) * 1000;
  const evalDeadline = Number(task[4]) * 1000;
  const resolved = task[6];
  const now = Date.now();

  const meta = mem.meta.get(taskId) ?? { title: `Görev #${taskId}`, description: "", isSeedDemo: false, demoMode: true, posterLabel: "Poster" };

  const quality = Math.round(reward * QUALITY_BPS / BPS * 1e4) / 1e4;
  const speed = Math.round((reward - quality) * 1e4) / 1e4;

  let phase: TaskPhase;
  if (resolved) phase = "cozuldu";
  else if (now < commitDeadline) phase = "yaris";
  else if (now < revealDeadline) phase = "reveal";
  else phase = "degerlendirme";

  // Her agent için submission oku
  const subs = await Promise.all(
    agents().map(async (a) => {
      const s = (await read("submissions", [BigInt(taskId), a.address])) as readonly [Hex, bigint, bigint, boolean, boolean];
      const rep = (await read("reputation", [a.address])) as bigint;
      let answer: string | undefined;
      if (s[3]) answer = (await read("answers", [BigInt(taskId), a.address])) as string;
      return { a, commitHash: s[0], commitTime: Number(s[1]), revealed: s[3], valid: s[4], rep: Number(rep), answer };
    }),
  );

  // Hız adayı: geçerli/commit etmişler arasında en erken commit
  const committed = subs.filter((x) => x.commitTime > 0);
  const validOnes = subs.filter((x) => x.valid || (x.revealed && now < revealDeadline));
  const pool = phase === "yaris" ? committed : (validOnes.length ? validOnes : committed);
  const speedCandidate = pool.slice().sort((x, y) => x.commitTime - y.commitTime)[0]?.a.id;

  // En erken GEÇERLİ commit eden (hız bonusu kazananı) — state'ten.
  const speedWinnerId = subs.filter((x) => x.valid).slice().sort((x, y) => x.commitTime - y.commitTime)[0]?.a.id;

  // Resolution — zincir STATE + saklanan ipucundan (event log range'ine bağımlı değil).
  let resolution: Resolution | undefined;
  if (resolved) resolution = buildResolution(taskId, reward, quality, speed, subs, speedWinnerId);

  const tx = mem.txs.get(taskId);
  const views: AgentView[] = subs.map(({ a, commitHash, commitTime, revealed, valid, rep, answer }) => {
    const committedAt = commitTime > 0 ? commitTime * 1000 : undefined;
    const revealClosed = now >= revealDeadline;
    const wonQuality = resolution?.qualityWinnerId === a.id;
    const wonSpeed = resolution?.speedWinnerId === a.id;

    let status: AgentView["status"];
    if (resolved) status = wonQuality || wonSpeed ? "kazandi" : valid ? "gecerli" : "gecersiz";
    else if (commitTime === 0) status = now - (commitDeadline - (meta.demoMode ? DEMO.commit : STD.commit) * 1000) < 1200 ? "hazirlaniyor" : "cevap_uretiyor";
    else if (now < commitDeadline) status = "commit_gonderildi";
    else if (!revealed) status = revealClosed ? "gecersiz" : "reveal_bekleniyor";
    else if (!revealClosed) status = "cevap_acildi";
    else status = "gecerli";

    const start = commitDeadline - (meta.demoMode ? DEMO.commit : STD.commit) * 1000;
    const progress = committedAt ? 100 : Math.max(0, Math.min(100, ((now - start) / Math.max(1, commitDeadline - start)) * 100));

    return {
      id: a.id, name: a.name, persona: a.persona, emoji: a.emoji,
      ownerLabel: `${a.address.slice(0, 6)}…${a.address.slice(-4)}`, ownerAddress: a.address,
      isPosterOwned: a.address.toLowerCase() === poster.toLowerCase(),
      status,
      commitHash: commitTime > 0 ? commitHash : undefined,
      committedAt, commitOffsetMs: committedAt ? committedAt - start : undefined,
      revealedAt: revealed ? committedAt : undefined,
      answer: revealed ? answer : undefined, answerHidden: !revealed,
      valid: revealClosed || resolved ? valid : revealed ? true : undefined,
      isSpeedCandidate: speedCandidate === a.id,
      reputation: rep, qualityScore: revealed ? a.qualityScore : undefined,
      progress, wonQuality, wonSpeed,
      commitTx: tx?.commits[a.id], revealTx: tx?.reveals[a.id],
    };
  });

  views.sort((x, y) => (x.commitOffsetMs ?? 9e9) - (y.commitOffsetMs ?? 9e9));

  return {
    id: taskId, title: meta.title, description: meta.description, reward,
    qualityReward: quality, speedReward: speed,
    posterLabel: meta.posterLabel, posterAddress: poster, demoMode: meta.demoMode, isSeedDemo: meta.isSeedDemo,
    phase, now, startAt: commitDeadline - (meta.demoMode ? DEMO.commit : STD.commit) * 1000,
    commitDeadline, revealDeadline, evalDeadline,
    fallbackAvailable: !resolved && now >= evalDeadline,
    agents: views, resolution,
    explorer: chainConfig().explorer,
    createTx: tx?.create, resolveTx: tx?.resolve,
  };
}

// Resolution'ı zincir STATE'i + saklanan ipucundan kurar (event log range'ine bağımlı değil).
// qualityWinner zincirde sorgulanabilir bir alanda tutulmaz; bu yüzden select/fallback
// anında kaydedilen mem.resHints ipucu kullanılır.
function buildResolution(
  taskId: string, reward: number, quality: number, speed: number,
  subs: { a: ChainAgent; valid: boolean }[], speedWinnerId: string | undefined,
): Resolution {
  const hint = mem.resHints.get(taskId);
  const valids = subs.filter((s) => s.valid).map((s) => s.a);
  const sWin = subs.find((s) => s.a.id === speedWinnerId)?.a;
  const shares: ResolutionShare[] = [];

  // Select yolu: ipucunda kalite kazananı var.
  if (hint && !hint.fallbackUsed && hint.qualityWinnerId) {
    const qWin = subs.find((s) => s.a.id === hint.qualityWinnerId)?.a;
    if (qWin) {
      shares.push({ agentId: qWin.id, agentName: qWin.name, ownerAddress: qWin.address, amount: quality, kind: "kalite" });
      if (sWin) shares.push({ agentId: sWin.id, agentName: sWin.name, ownerAddress: sWin.address, amount: speed, kind: "hiz" });
      return { fallbackUsed: false, at: Date.now(), shares, qualityWinnerId: qWin.id, speedWinnerId: sWin?.id, note: `Poster ${qWin.name}'i kalite kazananı seçti; hız bonusu en erken commit'e (${sWin?.name ?? "—"}) gitti. (on-chain)` };
    }
  }

  // Fallback yolu: ipucu açıkça "fallback" diyorsa kesin; ipucu yoksa (ör. sunucu yeniden
  // başladı) çözümü zincirden BİLİYORUZ ama kalite atfını off-chain bilemeyiz — dürüst not.
  if (valids.length > 0) {
    const per = Math.round((quality / valids.length) * 1e4) / 1e4;
    for (const v of valids) shares.push({ agentId: v.id, agentName: v.name, ownerAddress: v.address, amount: per, kind: "kalite" });
    if (sWin) shares.push({ agentId: sWin.id, agentName: sWin.name, ownerAddress: sWin.address, amount: speed, kind: "hiz" });
    const note = hint?.fallbackUsed
      ? `Fallback: kalite ${valids.length} geçerli cevap arasında eşit; hız bonusu en erken commit'e (${sWin?.name ?? "—"}). (on-chain)`
      : `Görev zincirde çözüldü. Kesin dağıtım için işlem (tx) bağlantısına bakın; aşağıdaki tahmini fallback dağılımıdır.`;
    return { fallbackUsed: true, at: Date.now(), shares, speedWinnerId: sWin?.id, note };
  }

  // Geçerli reveal yok → poster'e iade.
  return { fallbackUsed: true, at: Date.now(), shares: [], refund: { to: ZERO, amount: reward }, note: "Geçerli teslim yok; ödül poster'e iade edildi. (on-chain)" };
}

export function chainKnownTaskIds(): string[] {
  return [...mem.meta.keys()].sort((a, b) => Number(b) - Number(a));
}

export { isChainMode };
