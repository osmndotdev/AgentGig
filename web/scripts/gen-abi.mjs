// AgentGig ABI'sini forge artifact'inden web/lib/agentgig.abi.ts'e üretir.
// Kullanım: (forge build sonrası)  node web/scripts/gen-abi.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const art = JSON.parse(
  readFileSync(resolve(here, "../../contracts/out/AgentGig.sol/AgentGig.json"), "utf8"),
);
const out = `// AUTO-GENERATED from contracts/out/AgentGig.sol/AgentGig.json — do not edit by hand.
// Regenerate: node web/scripts/gen-abi.mjs
export const AGENTGIG_ABI = ${JSON.stringify(art.abi, null, 2)} as const;
`;
writeFileSync(resolve(here, "../lib/agentgig.abi.ts"), out);
console.log(`ABI written: ${art.abi.length} entries`);
