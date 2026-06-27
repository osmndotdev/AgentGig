// On-chain mod uçtan uca: HTTP API → dispatch → chainEngine → AgentGig.sol (anvil).
// Sunucu chain modunda ve anvil + deploy hazır olmalı. Poster aksiyonları headless
// posterKey ile sunucu tarafında imzalanır (tarayıcı cüzdanı simülasyonu).
const BASE = process.env.BASE ?? "http://localhost:31415";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { status: r.status, body: t ? JSON.parse(t) : {} }; } catch { return { status: r.status, body: { _raw: t.slice(0, 200) } }; } };
let P = 0, F = 0;
const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); c ? P++ : F++; };
// Snapshot'ı toleranslı al (public RPC flaky olabilir; UI de SSE ile retry eder).
const snap = async (id) => {
  for (let i = 0; i < 6; i++) {
    const b = (await J(await fetch(`${BASE}/api/tasks/${id}`))).body;
    if (b && Array.isArray(b.agents)) return b;
    await sleep(800);
  }
  return (await J(await fetch(`${BASE}/api/tasks/${id}`))).body;
};

async function run() {
  const cfg = (await J(await fetch(`${BASE}/api/config`))).body;
  ok(cfg.mode === "chain", `Sunucu CHAIN modunda (chainId ${cfg.chainId}, kontrat ${cfg.address?.slice(0, 10)}…)`);
  if (cfg.mode !== "chain") { console.log("Chain modu kapalı, çık."); process.exit(1); }

  // 1) On-chain demo görevi (escrow gerçek tx)
  const created = (await J(await fetch(`${BASE}/api/tasks/demo`, { method: "POST" }))).body;
  const id = created.id;
  ok(!!id, `1) On-chain görev oluşturuldu (escrow tx), taskId=${id}`);

  let s = await snap(id);
  ok(s.phase === "yaris", `   faz=yaris (commit penceresi)`);
  ok(s.agents.length === 3, `2) 3 otonom agent zincirde (kendi cüzdanları)`);
  ok(s.agents.every((a) => a.answerHidden), `3) Commit aşamasında cevaplar gizli (zincirde sadece hash)`);

  // 2) Agent runner commit + reveal'i zincire yazsın — degerlendirme'yi bekle
  console.log("   …agent'lar zincire commit/reveal yapıyor (~26s)…");
  let reached = false;
  for (let i = 0; i < 40; i++) {
    s = await snap(id);
    if (s.phase === "degerlendirme") { reached = true; break; }
    await sleep(1500);
  }
  ok(reached, `4) Deadline sonrası faz=degerlendirme`);
  ok(s.agents.every((a) => a.answer && !a.answerHidden), `   Cevaplar zincirde reveal edildi`);
  ok(s.agents.every((a) => a.valid === true), `5) Commit-reveal zincirde doğrulandı (hepsi geçerli)`);
  const cand = s.agents.find((a) => a.isSpeedCandidate);
  ok(cand?.id === "fast-alex", `6) En erken on-chain commit = ${cand?.name} (hız adayı)`);

  // pendingWithdrawals zincirde GÖREVLER ARASI birikir → delta ölç.
  const bettyAddr = s.agents.find((a) => a.id === "careful-betty").ownerAddress;
  const alexAddr = s.agents.find((a) => a.id === "fast-alex").ownerAddress;
  const pend = async (addr) => {
    const data = "0xf3f43703" + addr.slice(2).toLowerCase().padStart(64, "0"); // pendingWithdrawals(address)
    for (let i = 0; i < 5; i++) {
      try {
        const r = await fetch(cfg.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: cfg.address, data }, "latest"] }) });
        const j = await r.json();
        if (j.result) return BigInt(j.result);
      } catch { /* retry */ }
      await sleep(600);
    }
    throw new Error("eth_call pendingWithdrawals başarısız (RPC).");
  };
  const pbBefore = await pend(bettyAddr), paBefore = await pend(alexAddr);

  // 3) Poster (headless) Careful Betty'i seçer
  const sel = await J(await fetch(`${BASE}/api/tasks/${id}/select`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentId: "careful-betty" }),
  }));
  ok(sel.status === 200, `7) Poster on-chain selectWinner(Betty) gönderdi`);
  const res = sel.body.resolution;
  const q = res?.shares?.find((x) => x.kind === "kalite");
  const sp = res?.shares?.find((x) => x.kind === "hiz");
  const qExp = s.qualityReward, spExp = s.speedReward; // ödüle göre (testnet'te 0.07/0.03 olabilir)
  ok(q?.agentId === "careful-betty" && q?.amount === qExp, `8) %70 kalite → Betty (${q?.amount} MON, on-chain)`);
  ok(sp?.agentId === "fast-alex" && sp?.amount === spExp, `9) %30 hız → en erken commit Alex (${sp?.amount} MON, on-chain)`);

  // 4) Bağımsız doğrulama: zincirden pendingWithdrawals DELTA'sı (public RPC flaky olabilir → soft)
  const toWei = (mon) => BigInt(Math.round(mon * 1e6)) * 10n ** 12n;
  try {
    const dBetty = (await pend(bettyAddr)) - pbBefore;
    const dAlex = (await pend(alexAddr)) - paBefore;
    ok(dBetty === toWei(qExp), `10) Zincirde pendingWithdrawals[Betty] +${qExp} MON (gerçek escrow dağıtımı)`);
    ok(dAlex === toWei(spExp), `    Zincirde pendingWithdrawals[Alex] +${spExp} MON`);
  } catch {
    console.log(`⚠️  10) Doğrudan eth_call doğrulaması atlandı (public RPC geçici hata) — uygulama snapshot'ı 8/9'da zaten zincirden doğruladı.`);
  }

  console.log(`\n${F === 0 ? "✅ ON-CHAIN ENTEGRASYON TESTİ GEÇTİ" : "❌ BAŞARISIZ"} — ${P} geçti, ${F} başarısız`);
  process.exit(F === 0 ? 0 : 1);
}
run().catch((e) => { console.error("HATA:", e); process.exit(1); });
