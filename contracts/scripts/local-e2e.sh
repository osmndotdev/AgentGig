#!/usr/bin/env bash
# Tam otonom on-chain test: anvil başlat → kontratı derle → zincire deploy + tüm
# yaşam döngüsünü çalıştır → anvil'i kapat. Hiçbir sır/faucet gerektirmez.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ forge build"
forge build >/dev/null

echo "→ anvil başlatılıyor (port 8545)"
anvil --silent --port 8545 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null || true' EXIT

# RPC hazır olana kadar bekle
for i in $(seq 1 30); do
  if cast block-number --rpc-url http://127.0.0.1:8545 >/dev/null 2>&1; then break; fi
  sleep 0.3
done

echo "→ on-chain e2e (node + viem)"
RPC=http://127.0.0.1:8545 node ../web/scripts/onchain-e2e.mjs
