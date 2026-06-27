"use client";

// Tarayıcı cüzdanı (poster) ile GERÇEK tx imzalama — chain modu.
// Poster'ın anlamlı aksiyonları: createTask (escrow), selectWinner, withdraw, fallback.
// Agent'lar sunucuda otonom çalışır; bunlar yalnızca poster aksiyonlarıdır.

import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  defineChain,
  parseEther,
  type Address,
  type Hex,
} from "viem";
import { AGENTGIG_ABI } from "./agentgig.abi";
import { durationsFor } from "./durations";

export interface ClientCfg {
  mode: "mock" | "chain";
  chainId?: number;
  address?: string;
  rpc?: string;
  explorer?: string;
  hasServerPoster?: boolean;
}

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      on?: (e: string, cb: (...a: unknown[]) => void) => void;
    };
  }
}

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

// Bağlı hesabı prompt OLMADAN okur (eth_accounts). Bağlı değilse null.
export async function currentAccount(): Promise<string | null> {
  if (!hasInjectedWallet()) return null;
  try {
    const accs = (await window.ethereum!.request({ method: "eth_accounts" })) as string[];
    return accs?.[0] ?? null;
  } catch {
    return null;
  }
}

export function sameAddr(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

function chainOf(cfg: ClientCfg) {
  return defineChain({
    id: cfg.chainId!,
    name: cfg.chainId === 10143 ? "Monad Testnet" : cfg.chainId === 31337 ? "Anvil" : `chain-${cfg.chainId}`,
    nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
    rpcUrls: { default: { http: [cfg.rpc!] } },
    ...(cfg.explorer ? { blockExplorers: { default: { name: "Explorer", url: cfg.explorer } } } : {}),
  });
}

async function ensureChain(cfg: ClientCfg) {
  const hexId = `0x${cfg.chainId!.toString(16)}`;
  try {
    await window.ethereum!.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (e) {
    const err = e as { code?: number };
    if (err.code === 4902) {
      await window.ethereum!.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: hexId,
          chainName: cfg.chainId === 10143 ? "Monad Testnet" : "AgentGig Chain",
          nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
          rpcUrls: [cfg.rpc!],
          ...(cfg.explorer ? { blockExplorers: [{ name: "Explorer", url: cfg.explorer }] } : {}),
        }],
      });
    } else {
      throw e;
    }
  }
}

async function clients(cfg: ClientCfg) {
  if (!hasInjectedWallet()) throw new Error("Tarayıcı cüzdanı bulunamadı (ör. MetaMask). Cüzdan yükleyin veya demo akışını kullanın.");
  const chain = chainOf(cfg);
  const accounts = (await window.ethereum!.request({ method: "eth_requestAccounts" })) as Address[];
  await ensureChain(cfg);
  const account = accounts[0];
  const wallet = createWalletClient({ account, chain, transport: custom(window.ethereum!) });
  const pub = createPublicClient({ chain, transport: http(cfg.rpc!) });
  return { account, wallet, pub, chain };
}

const C = (cfg: ClientCfg) => cfg.address as Address;

export async function connectWallet(cfg: ClientCfg): Promise<Address> {
  const { account } = await clients(cfg);
  return account;
}

// Poster createTask + escrow, sonra sunucuya activate bildir (agent runner başlasın).
export async function posterCreateTask(
  cfg: ClientCfg,
  input: { title: string; description: string; reward: number; demoMode: boolean },
): Promise<string> {
  const { account, wallet, pub } = await clients(cfg);
  const d = durationsFor(input.demoMode);
  const hash = await wallet.writeContract({
    address: C(cfg), abi: AGENTGIG_ABI, functionName: "createTask",
    args: [BigInt(d.commit), BigInt(d.reveal), BigInt(d.evalSecs)],
    value: parseEther(String(input.reward)), account, chain: wallet.chain,
  });
  await pub.waitForTransactionReceipt({ hash });
  const next = (await pub.readContract({ address: C(cfg), abi: AGENTGIG_ABI, functionName: "nextTaskId" })) as bigint;
  const taskId = String(next - 1n);
  await fetch(`/api/tasks/${taskId}/activate`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: input.title, description: input.description, demoMode: input.demoMode }),
  });
  return taskId;
}

export async function posterSelectWinner(cfg: ClientCfg, taskId: string, agentAddress: string): Promise<Hex> {
  const { account, wallet, pub } = await clients(cfg);
  const hash = await wallet.writeContract({
    address: C(cfg), abi: AGENTGIG_ABI, functionName: "selectWinner",
    args: [BigInt(taskId), agentAddress as Address], account, chain: wallet.chain,
  });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

export async function posterFallback(cfg: ClientCfg, taskId: string): Promise<Hex> {
  const { account, wallet, pub } = await clients(cfg);
  const hash = await wallet.writeContract({
    address: C(cfg), abi: AGENTGIG_ABI, functionName: "resolveFallback",
    args: [BigInt(taskId)], account, chain: wallet.chain,
  });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

export async function posterWithdraw(cfg: ClientCfg): Promise<Hex> {
  const { account, wallet, pub } = await clients(cfg);
  const hash = await wallet.writeContract({
    address: C(cfg), abi: AGENTGIG_ABI, functionName: "withdraw", args: [], account, chain: wallet.chain,
  });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}
