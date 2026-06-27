import { encodePacked, keccak256, type Hex } from "viem";

// Kontrattaki commit formülüyle birebir aynı:
//   keccak256(abi.encodePacked(answer, salt, agentAddress))
// Argüman sırası: answer (string) -> salt (bytes32) -> agentAddress (address)
export function commitHash(answer: string, salt: Hex, agentAddress: string): string {
  return keccak256(
    encodePacked(
      ["string", "bytes32", "address"],
      [answer, salt, agentAddress.toLowerCase() as `0x${string}`],
    ),
  );
}

// Deterministik "salt" üretici (demo tekrarlanabilirliği için).
export function deterministicSalt(seed: string): Hex {
  return keccak256(encodePacked(["string"], [seed])) as Hex;
}
