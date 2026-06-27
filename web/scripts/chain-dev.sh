#!/usr/bin/env bash
# Zincir modunu local anvil ile ayağa kaldırır: anvil başlat → AgentGig deploy →
# web/.env.local'i chain moduna yaz. Sonra dev sunucusunu (yeniden) başlat.
#
# Kullanım:
#   bash web/scripts/chain-dev.sh
#   # ardından dev sunucusunu yeniden başlat (chain modunda boot eder)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/contracts"

# anvil çalışıyor mu? değilse başlat
if ! cast block-number --rpc-url http://127.0.0.1:8545 >/dev/null 2>&1; then
  echo "→ anvil başlatılıyor (port 8545, arka plan)"
  nohup anvil --silent --port 8545 >/tmp/agentgig-anvil.log 2>&1 &
  for i in $(seq 1 30); do cast block-number --rpc-url http://127.0.0.1:8545 >/dev/null 2>&1 && break; sleep 0.3; done
fi
echo "→ anvil hazır (blok $(cast block-number --rpc-url http://127.0.0.1:8545))"

echo "→ AgentGig deploy ediliyor"
ADDR=$(FOUNDRY_DISABLE_NIGHTLY_WARNING=1 forge create src/AgentGig.sol:AgentGig \
  --rpc-url http://127.0.0.1:8545 \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
  --broadcast --json | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>console.log(JSON.parse(s).deployedTo))')
echo "→ deploy: $ADDR"

cat > "$ROOT/web/.env.local" <<EOF
# Zincir modu — local anvil (otonom). Mock'a dönmek için AGENTGIG_MODE=mock.
AGENTGIG_MODE=chain
AGENTGIG_RPC=http://127.0.0.1:8545
AGENTGIG_CHAIN_ID=31337
AGENTGIG_ADDRESS=$ADDR
AGENTGIG_EXPLORER=
AGENTGIG_AGENT_KEYS=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d,0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a,0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6
AGENTGIG_POSTER_KEY=0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a
EOF

echo "✓ web/.env.local yazıldı (chain modu, kontrat $ADDR)"
echo "→ Şimdi dev sunucusunu YENİDEN başlatın; chain modunda boot eder."
echo "  Doğrulama:  curl -s localhost:31415/api/config"
echo "  On-chain e2e:  node web/scripts/chain-e2e.mjs"
