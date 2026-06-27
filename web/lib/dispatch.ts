// Mock engine ile on-chain engine arasında tek giriş noktası.
// Zincir modu kapalıysa (veya yapılandırılmamışsa) her şey güvenilir mock'a düşer.

import * as mock from "./engine";
import * as chain from "./chainEngine";
import { chainConfig, isChainMode } from "./chain";
import { realAgentsEnabled, llmModelLabel } from "./llm";
import type { TaskSnapshot } from "./types";

export function modeInfo() {
  const c = chainConfig();
  const realAgents = realAgentsEnabled();
  return {
    mode: c.enabled ? "chain" : "mock",
    chainId: c.enabled ? c.chainId : undefined,
    address: c.enabled ? c.address : undefined,
    rpc: c.enabled ? c.rpc : undefined,
    explorer: c.enabled ? c.explorer : undefined,
    hasServerPoster: c.enabled ? !!c.posterKey : false,
    agentAddresses: c.enabled ? c.agentKeys.length : 0,
    realAgents, // OPENROUTER_API_KEY varsa gerçek LLM cevapları
    agentModels: realAgents
      ? { "fast-alex": llmModelLabel("fast-alex"), "careful-betty": llmModelLabel("careful-betty"), "creative-carl": llmModelLabel("creative-carl") }
      : undefined,
  };
}

export interface TaskRow {
  id: string; title: string; reward: number; phase: string; demoMode: boolean; isSeedDemo: boolean;
}
export async function listAny(): Promise<TaskRow[]> {
  if (isChainMode()) {
    const ids = chain.chainKnownTaskIds();
    const rows = await Promise.all(ids.map((id) => chain.chainSnapshot(id)));
    return rows.filter(Boolean).map((s) => ({
      id: s!.id, title: s!.title, reward: s!.reward, phase: s!.phase, demoMode: s!.demoMode, isSeedDemo: s!.isSeedDemo,
    }));
  }
  return mock.listTasks().map((t) => {
    const s = mock.snapshot(t);
    return { id: s.id, title: s.title, reward: s.reward, phase: s.phase, demoMode: s.demoMode, isSeedDemo: s.isSeedDemo };
  });
}

export async function snapshotAny(id: string): Promise<TaskSnapshot | null> {
  if (isChainMode()) return chain.chainSnapshot(id);
  const t = mock.getTask(id);
  return t ? mock.snapshot(t) : null;
}

export async function createTaskAny(input: {
  title: string; description: string; reward: number; demoMode: boolean; includePosterAgent?: boolean;
}): Promise<string> {
  if (isChainMode()) return chain.chainCreateTask(input); // posterKey gerekli (headless)
  return mock.createTask(input).id;
}

export async function seedDemoAny(): Promise<string> {
  if (isChainMode()) {
    const { SEED_DEMO } = await import("./answers");
    // Testnet'te gerçek MON harcandığı için ödül AGENTGIG_DEMO_REWARD ile küçültülebilir.
    const reward = Number(process.env.AGENTGIG_DEMO_REWARD ?? 10) || 10;
    return chain.chainCreateTask({ title: SEED_DEMO.title, description: SEED_DEMO.description, reward, demoMode: true });
  }
  return mock.seedDemoTask().id;
}

export async function selectWinnerAny(id: string, agentId: string): Promise<TaskSnapshot> {
  if (isChainMode()) {
    await chain.chainSelectWinner(id, agentId);
    return (await chain.chainSnapshot(id))!;
  }
  return mock.selectWinner(id, agentId);
}

export async function fallbackAny(id: string): Promise<TaskSnapshot> {
  if (isChainMode()) {
    await chain.chainResolveFallback(id);
    return (await chain.chainSnapshot(id))!;
  }
  return mock.forceTimeout(id);
}

export async function activateAny(id: string, meta: { title: string; description: string; demoMode: boolean }) {
  if (!isChainMode()) return;
  await chain.chainActivate(id, { ...meta, isSeedDemo: false, posterLabel: "Poster" });
}

export class DispatchError extends Error {}
export { mock };
