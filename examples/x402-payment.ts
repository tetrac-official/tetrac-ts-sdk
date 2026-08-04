/**
 * x402 micropayment example.
 *
 * Each paid call sends $0.05 USDC on Solana mainnet to the Tetractreasury, then
 * makes the request. The wallet must hold USDC plus a little SOL for fees.
 *
 * Run: SOLANA_SECRET_KEY=… SOLANA_RPC=https://… npx tsx examples/x402-payment.ts
 */
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  x402: {
    // Base58 secret key (Phantom export), a 64-byte Uint8Array, or a number[].
    keypair: process.env.SOLANA_SECRET_KEY!,
    rpcUrl: process.env.SOLANA_RPC!,
    // Log every micropayment so you can see what you spent.
    onPayment: (r) => console.log(`paid ${r.amount} microUSDC — tx ${r.signature}`),
  },
  // Confirm the server accepted each payment.
  onReceipt: (receipt) => console.log("x402 receipt:", receipt),
});

async function main() {
  console.log("paying from:", ttc.x402?.payer);

  // One payment, one scan.
  const scan = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "4h" });
  console.log("signal:", scan.data.signal.direction, "@", scan.data.price);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
