// On-chain mod uçtan uca: HTTP API → dispatch → chainEngine → AgentGig.sol (anvil).
// Sunucu chain modunda ve anvil + deploy hazır olmalı. Poster aksiyonları headless
// posterKey ile sunucu tarafında imzalanır (tarayıcı cüzdanı simülasyonu).
const BASE = process.env.BASE ?? "http://localhost:3000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { status: r.status, body: t ? JSON.parse(t) : {} }; } catch { return { status: r.status, body: { _raw: t.slice(0, 200) } }; } };
let P = 0, F = 0;
const ok = (c, m) => { console.log(`${c ? "✅" : "❌"} ${m}`); c ? P++ : F++; };
const snap = async (id) => (await J(await fetch(`${BASE}/api/tasks/${id}`))).body;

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
    const r = await fetch(cfg.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: cfg.address, data }, "latest"] }) });
    return BigInt((await r.json()).result);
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
  ok(q?.agentId === "careful-betty" && q?.amount === 7, `8) %70 kalite → Betty (${q?.amount} MON, on-chain)`);
  ok(sp?.agentId === "fast-alex" && sp?.amount === 3, `9) %30 hız → en erken commit Alex (${sp?.amount} MON, on-chain)`);

  // 4) Zincirden doğrula: bu görevin escrow dağıtım DELTA'sı
  const dBetty = (await pend(bettyAddr)) - pbBefore;
  const dAlex = (await pend(alexAddr)) - paBefore;
  ok(dBetty === 7000000000000000000n, `10) Zincirde pendingWithdrawals[Betty] +7 MON (gerçek escrow dağıtımı)`);
  ok(dAlex === 3000000000000000000n, `    Zincirde pendingWithdrawals[Alex] +3 MON`);

  console.log(`\n${F === 0 ? "✅ ON-CHAIN ENTEGRASYON TESTİ GEÇTİ" : "❌ BAŞARISIZ"} — ${P} geçti, ${F} başarısız`);
  process.exit(F === 0 ? 0 : 1);
}
run().catch((e) => { console.error("HATA:", e); process.exit(1); });
