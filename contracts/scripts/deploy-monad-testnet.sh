#!/usr/bin/env bash
# AgentGig.sol'u Monad TESTNET'e deploy eder. Özel anahtar şifreli keystore'da kalır
# (~/.monskills/keystore), plaintext'e ASLA çıkarılmaz — forge --keystore kullanır.
#
# Önkoşul: keystore cüzdanı testnet MON ile fonlanmış olmalı (faucet).
#   Adresi öğren:  cast wallet list --dir ~/.monskills/keystore --max-senders 1
#   Faucet:        https://testnet.monad.xyz  (cüzdan adresini fonla)
set -euo pipefail
cd "$(dirname "$0")/.."

RPC="${MONAD_RPC:-https://testnet-rpc.monad.xyz}"
CHAIN_ID=10143
KEYDIR="$HOME/.monskills/keystore"
KEYFILE="$(ls "$KEYDIR" 2>/dev/null | head -1 || true)"

if [ -z "$KEYFILE" ]; then
  echo "✗ Keystore bulunamadı. Önce oluştur:"
  echo "    mkdir -p $KEYDIR && cast wallet new $KEYDIR --unsafe-password \"\""
  exit 1
fi

ADDR="$(cast wallet address --keystore "$KEYDIR/$KEYFILE" --password "")"
BAL="$(cast balance "$ADDR" --rpc-url "$RPC" 2>/dev/null || echo 0)"
echo "Deployer : $ADDR"
echo "Bakiye   : $(cast from-wei "$BAL") MON"
echo "RPC      : $RPC (chain $CHAIN_ID)"

if [ "$BAL" = "0" ]; then
  echo ""
  echo "✗ Bakiye 0. Faucet'ten fonla:  https://testnet.monad.xyz  → $ADDR"
  exit 1
fi

echo "→ forge build"
forge build >/dev/null

echo "→ deploy (forge create, keystore ile)"
OUT="$(forge create src/AgentGig.sol:AgentGig \
  --rpc-url "$RPC" \
  --keystore "$KEYDIR/$KEYFILE" \
  --password "" \
  --broadcast 2>&1)"
echo "$OUT"

# "Deployed to:" satırından adresi al (tx hash 64 hex'le karışmasın diye satırı sabitliyoruz)
DEPLOYED="$(echo "$OUT" | grep -i 'Deployed to' | grep -ioE '0x[a-fA-F0-9]{40}' | head -1)"
if [ -n "$DEPLOYED" ]; then
  echo ""
  echo "✓ AgentGig deploy edildi: $DEPLOYED"
  echo "  Explorer: https://testnet.monadscan.com/address/$DEPLOYED"
  echo "→ canlı sanity: QUALITY_BPS = $(cast call "$DEPLOYED" 'QUALITY_BPS()(uint256)' --rpc-url "$RPC")  (beklenen 7000)"
  echo ""
  echo "İsteğe bağlı doğrulama (sourcify):"
  echo "  forge verify-contract $DEPLOYED src/AgentGig.sol:AgentGig --chain $CHAIN_ID --verifier sourcify --rpc-url $RPC"
fi
