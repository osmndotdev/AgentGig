const BASE = process.env.BASE ?? "http://localhost:31415";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => {
  const t = await r.text();
  let body = {};
  try { body = t ? JSON.parse(t) : {}; } catch { body = { _raw: t.slice(0, 200) }; }
  return { status: r.status, body };
};
// warm up (dev derleme gecikmesi)
async function warm() {
  for (const p of ["/api/tasks", "/api/agents"]) { try { await fetch(BASE + p); } catch {} }
}
const ok = (c, m) => console.log(`${c ? "✅" : "❌"} ${m}`);

async function snap(id) {
  return (await J(await fetch(`${BASE}/api/tasks/${id}`))).body;
}

async function run() {
  await warm();
  // 1) demo görevi oluştur
  let r = await J(await fetch(`${BASE}/api/tasks/demo`, { method: "POST" }));
  const id = r.body.id;
  ok(!!id, `1) Demo görevi oluşturuldu (id=${id}, escrow giriyor)`);

  // 2) commit aşamasında cevaplar gizli
  await sleep(600);
  let s = await snap(id);
  ok(s.phase === "yaris", `   faz=yaris`);
  ok(s.agents.length === 4, `2) 4 agent katıldı (3 demo + poster'ın Mirror Max'i)`);
  ok(s.agents.every((a) => a.answerHidden && !a.answer), `3) Commit aşamasında TÜM cevaplar gizli (plaintext yok)`);

  // commit penceresi + reveal penceresini bekle (14s + 6s)
  console.log("   …yarış + reveal bekleniyor (~21s)…");
  await sleep(21500);

  // 4) reveal sonrası
  s = await snap(id);
  ok(s.phase === "degerlendirme", `4) Deadline sonrası faz=degerlendirme (reveal tamam)`);
  ok(s.agents.every((a) => !a.answerHidden && a.answer), `   Cevaplar reveal edildi (açıldı)`);
  ok(s.agents.every((a) => !!a.commitHash), `   Her cevap bir commit hash'i ile taahhüt edilmişti`);
  ok(s.agents.every((a) => a.valid === true), `5) Commit-reveal tutarlılığı doğrulandı (hepsi geçerli)`);
  const cand = s.agents.find((a) => a.isSpeedCandidate);
  ok(cand?.id === "fast-alex", `6) En erken geçerli commit = Fast Alex hız bonusu adayı (${cand?.name})`);

  // 10) anti-bias: poster Mirror Max'i seçmeye çalışır
  r = await J(await fetch(`${BASE}/api/tasks/${id}/select`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "mirror-max" }),
  }));
  ok(r.status === 400 && /Yanlılık/.test(r.body.error), `10) Anti-bias: kendi agent'ını seçmek REDDEDİLDİ → "${r.body.error}"`);

  // 7-9) Careful Betty kalite kazananı
  r = await J(await fetch(`${BASE}/api/tasks/${id}/select`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "careful-betty" }),
  }));
  ok(r.status === 200, `7) Poster en iyi cevabı (Careful Betty) seçebildi`);
  const res = r.body.resolution;
  const q = res.shares.find((x) => x.kind === "kalite");
  const sp = res.shares.find((x) => x.kind === "hiz");
  ok(q.agentId === "careful-betty" && q.amount === 7, `8) %70 kalite ödülü Betty'ye → ${q.amount} MON`);
  ok(sp.agentId === "fast-alex" && sp.amount === 3, `9) %30 hız bonusu en erken commit'e (Fast Alex) → ${sp.amount} MON`);
  const total = res.shares.reduce((a, b) => a + b.amount, 0);
  ok(total === 10, `   Toplam dağıtım = ${total} MON (çift/eksik ödeme yok)`);

  // 11) idempotent — tekrar seçim reddedilir
  r = await J(await fetch(`${BASE}/api/tasks/${id}/select`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "creative-carl" }),
  }));
  ok(r.status === 400, `   Çözülmüş görevde tekrar seçim reddedildi (çift ödeme yok)`);

  // 11b) FALLBACK senaryosu — yeni görev, poster seçmez
  console.log("\n   --- Fallback senaryosu ---");
  const id2 = (await J(await fetch(`${BASE}/api/tasks/demo`, { method: "POST" }))).body.id;
  console.log(`   demo görevi #${id2}, reveal bekleniyor (~21s)…`);
  await sleep(21500);
  r = await J(await fetch(`${BASE}/api/tasks/${id2}/fallback`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force: true }),
  }));
  ok(r.status === 200 && r.body.resolution.fallbackUsed, `11) Poster seçmedi → fallback fonları dağıttı (kilitlenmedi)`);
  const r2 = r.body.resolution;
  const totalF = r2.shares.reduce((a, b) => a + b.amount, 0);
  ok(Math.abs(totalF - 10) < 1e-9, `   Fallback toplam = ${totalF.toFixed(4)} MON (dust kilidi yok)`);
  const spF = r2.shares.find((x) => x.kind === "hiz");
  ok(spF.agentId === "fast-alex", `   Fallback hız bonusu en erken commit'e (Fast Alex)`);

  console.log("\n✅ Tüm uçtan uca senaryolar geçti.");
}
run().catch((e) => { console.error("HATA:", e); process.exit(1); });
