// Zincir (on-chain) modu yapılandırması — SUNUCU tarafı.
//
// Mock mod varsayılandır ve dış servis/RPC çökse bile demo çalışır. Zincir modu
// .env.local ile açılır:
//
//   AGENTGIG_MODE=chain
//   AGENTGIG_RPC=http://127.0.0.1:8545         # anvil veya Monad testnet RPC
//   AGENTGIG_CHAIN_ID=31337                     # anvil 31337 / Monad testnet 10143
//   AGENTGIG_ADDRESS=0x...                      # deploy edilmiş AgentGig adresi
//   AGENTGIG_EXPLORER=                          # opsiyonel (testnet.monadscan.com)
//   AGENTGIG_AGENT_KEYS=0x..,0x..,0x..          # 3 demo agent cüzdanı (kendi sahibi)
//   AGENTGIG_POSTER_KEY=0x..                    # opsiyonel: headless test için demo poster
//
// Tarayıcı tarafı NEXT_PUBLIC_* değişkenlerini kullanır (bkz. chainClient.ts).

import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AGENTGIG_ABI } from "./agentgig.abi";

export const ABI = AGENTGIG_ABI;

export interface ChainConfig {
  enabled: boolean;
  rpc: string;
  chainId: number;
  address: Hex;
  explorer?: string;
  agentKeys: Hex[];
  posterKey?: Hex;
}

function parseKeys(s?: string): Hex[] {
  if (!s) return [];
  return s
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => (k.startsWith("0x") ? k : `0x${k}`) as Hex);
}

let _cfg: ChainConfig | null = null;
export function chainConfig(): ChainConfig {
  if (_cfg) return _cfg;
  const mode = (process.env.AGENTGIG_MODE ?? "mock").toLowerCase();
  const address = (process.env.AGENTGIG_ADDRESS ?? "") as Hex;
  const agentKeys = parseKeys(process.env.AGENTGIG_AGENT_KEYS);
  const enabled = mode === "chain" && !!address && agentKeys.length >= 1;
  _cfg = {
    enabled,
    rpc: process.env.AGENTGIG_RPC ?? "http://127.0.0.1:8545",
    chainId: Number(process.env.AGENTGIG_CHAIN_ID ?? 31337),
    address,
    explorer: process.env.AGENTGIG_EXPLORER || undefined,
    agentKeys,
    posterKey: parseKeys(process.env.AGENTGIG_POSTER_KEY)[0],
  };
  return _cfg;
}

export function isChainMode(): boolean {
  return chainConfig().enabled;
}

let _chain: ReturnType<typeof defineChain> | null = null;
export function viemChain() {
  if (_chain) return _chain;
  const c = chainConfig();
  _chain = defineChain({
    id: c.chainId,
    name: c.chainId === 10143 ? "Monad Testnet" : c.chainId === 31337 ? "Anvil" : `chain-${c.chainId}`,
    nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
    rpcUrls: { default: { http: [c.rpc] } },
    ...(c.explorer ? { blockExplorers: { default: { name: "MonadScan", url: c.explorer } } } : {}),
  });
  return _chain;
}

let _pub: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (_pub) return _pub;
  const c = chainConfig();
  _pub = createPublicClient({ chain: viemChain(), transport: http(c.rpc) }) as PublicClient;
  return _pub;
}

export function walletFor(key: Hex): WalletClient {
  return createWalletClient({ account: privateKeyToAccount(key), chain: viemChain(), transport: http(chainConfig().rpc) });
}

export function explorerTx(hash: string): string | undefined {
  const c = chainConfig();
  return c.explorer ? `${c.explorer.replace(/\/$/, "")}/tx/${hash}` : undefined;
}
export function explorerAddr(addr: string): string | undefined {
  const c = chainConfig();
  return c.explorer ? `${c.explorer.replace(/\/$/, "")}/address/${addr}` : undefined;
}
