/**
 * x402 micropayment example — pay-per-call, no account needed.
 *
 * Each paid call sends $0.05 USDC on Solana mainnet to the Tetractreasury, then
 * makes the request. The wallet must hold USDC plus a little SOL for fees.
 *
 * Needs the optional peers:  npm install @solana/web3.js @solana/spl-token
 * Run: SOLANA_SECRET_KEY=… SOLANA_RPC=https://… npx tsx examples/x402-payment.ts
 */
import { TtcClient } from "@tetrac/sdk";
import { X402Signer } from "@tetrac/sdk/x402";

// Built here rather than passed as options to `TtcClient`: the signer needs
// `@solana/web3.js`, and the SDK core deliberately cannot import it — that is
// what keeps 58 KB of Solana out of every consumer's bundle. `TtcClient` accepts
// anything matching `PaymentSigner`, so this is one implementation, not a
// requirement.
const signer = new X402Signer({
  // Base58 secret key (Phantom export), a 64-byte Uint8Array, or a number[].
  keypair: process.env.SOLANA_SECRET_KEY!,
  rpcUrl: process.env.SOLANA_RPC!,
  // Log every micropayment so you can see what you spent.
  onPayment: (r) => console.log(`paid ${r.amount} microUSDC — tx ${r.signature}`),
});

const ttc = new TtcClient({
  x402: signer,
  // Confirm the server accepted each payment.
  onReceipt: (receipt) => console.log("x402 receipt:", receipt),
});

async function main() {
  // Read the payer from the signer, not from `ttc.x402` — the client only knows
  // the `PaymentSigner` shape (`createHeader()`), not this implementation.
  console.log("paying from:", signer.payer);

  // ⚠️ One real on-chain payment per request. The server records each signature
  // and rejects replays, so there is no way to reuse one across calls.
  const scan = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "4h" });
  console.log("signal:", scan.data.signal.direction, "@", scan.data.price);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
