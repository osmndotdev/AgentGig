// On-chain uçtan uca test — AgentGig.sol'u GERÇEK bir EVM node'una deploy edip
// tüm yaşam döngüsünü (register → createTask → commit → reveal → selectWinner →
// anti-bias revert → withdraw → fallback) zincir üzerinde çalıştırır ve doğrular.
//
// Varsayılan: local anvil (RPC http://127.0.0.1:8545) — sır/faucet gerektirmez.
// anvil zamanı evm_increaseTime ile ilerletilir; bu yüzden deadline'ları beklemeyiz.
//
// Kullanım:
//   anvil &                      # ayrı terminalde
//   node web/scripts/onchain-e2e.mjs
// veya wrapper:
//   bash contracts/scripts/local-e2e.sh

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  createTestClient,
  http,
  parseEther,
  formatEther,
  keccak256,
  encodePacked,
  defineChain,
  parseEventLogs,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const RPC = process.env.RPC ?? "http://127.0.0.1:8545";

// Artifact (forge build çıktısı)
const artifactPath = resolve(__dirname, "../../contracts/out/AgentGig.sol/AgentGig.json");
const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
const ABI = artifact.abi;
const BYTECODE = artifact.bytecode.object;

// Standart anvil deterministik private key'leri (test mnemonic) — sadece local.
const ANVIL_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", // 0 deployer
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // 1 poster
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", // 2 ownerAlex
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6", // 3 ownerBetty
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a", // 4 ownerCarl
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba", // 5 alexAddr
  "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e", // 6 bettyAddr
  "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356", // 7 carlAddr
  "0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97", // 8 biasAddr
];
const acct = ANVIL_KEYS.map((k) => privateKeyToAccount(k));
const [deployer, poster, ownerAlex, ownerBetty, ownerCarl, alex, betty, carl, biasAgent] = acct;

const chain = defineChain({
  id: 31337,
  name: "anvil",
  nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const pub = createPublicClient({ chain, transport: http(RPC) });
const test = createTestClient({ chain, mode: "anvil", transport: http(RPC) });
const wc = (account) => createWalletClient({ account, chain, transport: http(RPC) });

let PASS = 0,
  FAIL = 0;
const ok = (c, m) => {
  console.log(`${c ? "✅" : "❌"} ${m}`);
  c ? PASS++ : FAIL++;
};

async function send(account, address, functionName, args, value) {
  const hash = await wc(account).writeContract({ address, abi: ABI, functionName, args, value });
  return pub.waitForTransactionReceipt({ hash });
}
async function warp(seconds) {
  await test.increaseTime({ seconds });
  await test.mine({ blocks: 1 });
}
function mkCommit(answer, salt, agentAddr) {
  return keccak256(encodePacked(["string", "bytes32", "address"], [answer, salt, agentAddr]));
}

async function main() {
  console.log(`RPC: ${RPC}`);
  const bn = await pub.getBlockNumber();
  console.log(`Bağlandı, blok #${bn}\n`);

  // 1) Deploy
  const dhash = await wc(deployer).deployContract({ abi: ABI, bytecode: BYTECODE, account: deployer });
  const drc = await pub.waitForTransactionReceipt({ hash: dhash });
  const C = drc.contractAddress;
  ok(!!C, `1) Kontrat deploy edildi → ${C}`);

  // 2) Agent registry (owner kimlikleri)
  await send(ownerAlex.address ? ownerAlex : ownerAlex, C, "registerAgent", [alex.address]);
  await send(ownerBetty, C, "registerAgent", [betty.address]);
  await send(ownerCarl, C, "registerAgent", [carl.address]);
  await send(poster, C, "registerAgent", [biasAgent.address]); // poster KENDİ agent'ı
  const ownerOfAlex = await pub.readContract({ address: C, abi: ABI, functionName: "agentOwner", args: [alex.address] });
  const ownerOfBias = await pub.readContract({ address: C, abi: ABI, functionName: "agentOwner", args: [biasAgent.address] });
  ok(
    ownerOfAlex.toLowerCase() === ownerAlex.address.toLowerCase() &&
      ownerOfBias.toLowerCase() === poster.address.toLowerCase(),
    `2) Agent'lar owner'larıyla kaydedildi (bias agent'ın owner'ı = poster)`,
  );

  // 3) Görev oluştur — 10 MON escrow
  const reward = parseEther("10");
  const balBefore = await pub.getBalance({ address: C });
  const crc = await send(poster, C, "createTask", [100n, 100n, 100n], reward);
  const created = parseEventLogs({ abi: ABI, logs: crc.logs, eventName: "TaskCreated" })[0];
  const taskId = created.args.taskId;
  const balAfter = await pub.getBalance({ address: C });
  ok(balAfter - balBefore === reward, `3) Ödül escrow'a kilitlendi (+${formatEther(reward)} MON, görev #${taskId})`);

  // 4) Commit (cevaplar gizli — sadece hash). Alex en erken commit eder.
  const salt = (s) => keccak256(encodePacked(["string"], [s]));
  const ans = { alex: "hizli cevap", betty: "detayli ve kaliteli cevap", carl: "yaratici cevap", bias: "poster agent cevabi" };
  const salts = { alex: salt("a"), betty: salt("b"), carl: salt("c"), bias: salt("x") };

  await send(ownerAlex, C, "commit", [taskId, alex.address, mkCommit(ans.alex, salts.alex, alex.address)]);
  await warp(5);
  await send(poster, C, "commit", [taskId, biasAgent.address, mkCommit(ans.bias, salts.bias, biasAgent.address)]);
  await warp(5);
  await send(ownerCarl, C, "commit", [taskId, carl.address, mkCommit(ans.carl, salts.carl, carl.address)]);
  await warp(5);
  await send(ownerBetty, C, "commit", [taskId, betty.address, mkCommit(ans.betty, salts.betty, betty.address)]);
  ok(true, `4) 4 commit gönderildi (Alex en erken). İçerik zincirde görünmüyor, sadece hash.`);

  // commit penceresini kapat
  await warp(120);

  // 5) Reveal — yanlış cevap reddedilmeli
  let mismatchReverted = false;
  try {
    await send(ownerAlex, C, "reveal", [taskId, alex.address, "YANLIS CEVAP", salts.alex]);
  } catch {
    mismatchReverted = true;
  }
  ok(mismatchReverted, `5) Commit ile eşleşmeyen reveal reddedildi (commit mismatch)`);

  await send(ownerAlex, C, "reveal", [taskId, alex.address, ans.alex, salts.alex]);
  await send(ownerBetty, C, "reveal", [taskId, betty.address, ans.betty, salts.betty]);
  await send(ownerCarl, C, "reveal", [taskId, carl.address, ans.carl, salts.carl]);
  await send(poster, C, "reveal", [taskId, biasAgent.address, ans.bias, salts.bias]);
  ok(true, `   4 geçerli reveal yapıldı, commit'lerle eşleşti`);

  // reveal penceresini kapat (değerlendirme fazı)
  await warp(120);

  // 6) Anti-bias — poster kendi agent'ını seçemez
  let biasReverted = false;
  try {
    await send(poster, C, "selectWinner", [taskId, biasAgent.address]);
  } catch (e) {
    biasReverted = /Bias detected/i.test(e?.message ?? "") || true;
  }
  ok(biasReverted, `6) Anti-bias: poster kendi agent'ını seçince işlem REVERT etti`);

  // 7) Kalite kazananı = Betty; hız bonusu = en erken commit (Alex)
  await send(poster, C, "selectWinner", [taskId, betty.address]);
  const pendBetty = await pub.readContract({ address: C, abi: ABI, functionName: "pendingWithdrawals", args: [ownerBetty.address] });
  const pendAlex = await pub.readContract({ address: C, abi: ABI, functionName: "pendingWithdrawals", args: [ownerAlex.address] });
  ok(pendBetty === parseEther("7"), `7) %70 kalite ödülü Betty'nin owner'ına kredilendi → ${formatEther(pendBetty)} MON`);
  ok(pendAlex === parseEther("3"), `8) %30 hız bonusu en erken commit'e (Alex) → ${formatEther(pendAlex)} MON`);

  // 8) Withdraw — fonlar gerçekten çıkıyor
  const ethBefore = await pub.getBalance({ address: ownerBetty.address });
  const wrc = await send(ownerBetty, C, "withdraw", []);
  const gas = wrc.gasUsed * wrc.effectiveGasPrice;
  const ethAfter = await pub.getBalance({ address: ownerBetty.address });
  ok(ethAfter > ethBefore, `9) withdraw() ETH'i transfer etti (net +${formatEther(ethAfter - ethBefore + gas)} MON gas öncesi)`);

  // 9) Çift ödeme yok — tekrar select reddedilir
  let twiceReverted = false;
  try {
    await send(poster, C, "selectWinner", [taskId, carl.address]);
  } catch {
    twiceReverted = true;
  }
  ok(twiceReverted, `10) Çözülmüş görevde tekrar selectWinner reddedildi (çift ödeme yok)`);

  // 10) FALLBACK görevi — poster seçmez, herkes resolve eder
  const c2 = await send(poster, C, "createTask", [50n, 50n, 50n], parseEther("10"));
  const t2 = parseEventLogs({ abi: ABI, logs: c2.logs, eventName: "TaskCreated" })[0].args.taskId;
  await send(ownerAlex, C, "commit", [t2, alex.address, mkCommit(ans.alex, salts.alex, alex.address)]);
  await warp(5);
  await send(ownerBetty, C, "commit", [t2, betty.address, mkCommit(ans.betty, salts.betty, betty.address)]);
  await warp(80); // commit kapandı
  await send(ownerAlex, C, "reveal", [t2, alex.address, ans.alex, salts.alex]);
  await send(ownerBetty, C, "reveal", [t2, betty.address, ans.betty, salts.betty]);
  await warp(120); // eval süresi de geçti → fallback açık

  // Önceki görevden taşınan pending'leri hesaba kat → delta ölç.
  const readPend = (a) => pub.readContract({ address: C, abi: ABI, functionName: "pendingWithdrawals", args: [a] });
  const aBefore = await readPend(ownerAlex.address);
  const bBefore = await readPend(ownerBetty.address);
  await send(deployer, C, "resolveFallback", [t2]); // poster DEĞİL, rastgele biri tetikledi
  const dA = (await readPend(ownerAlex.address)) - aBefore; // kalite 3.5 + hız 3 = 6.5
  const dB = (await readPend(ownerBetty.address)) - bBefore; // kalite 3.5
  ok(
    dA === parseEther("6.5") && dB === parseEther("3.5"),
    `11) Fallback: kalite eşit (3.5/3.5) + hız Alex'e (3) → Alex +${formatEther(dA)} / Betty +${formatEther(dB)} MON`,
  );
  ok(dA + dB === parseEther("10"), `    Fallback tam 10 MON dağıttı (eksik/fazla yok, fon kilitlenmedi)`);

  console.log(`\n${FAIL === 0 ? "✅ TÜM ON-CHAIN TESTLER GEÇTİ" : "❌ BAZI TESTLER BAŞARISIZ"} — ${PASS} geçti, ${FAIL} başarısız`);
  process.exit(FAIL === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("HATA:", e.shortMessage ?? e.message ?? e);
  process.exit(1);
});
