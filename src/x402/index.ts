/**
 * `@tetrac/sdk/x402` — pay-per-call auth via Solana USDC micropayments.
 *
 * Split out of the core entry because it is the package's only heavy
 * dependency: `@solana/web3.js` + `@solana/spl-token` are 58 KB gzipped across
 * 60 transitive packages, and consumers who authenticate with a session token
 * never execute a line of it. They are declared as **optional peer
 * dependencies** — install them yourself if you use this subpath:
 *
 * ```bash
 * npm install @solana/web3.js @solana/spl-token
 * ```
 *
 * ```ts
 * import { TtcClient } from "@tetrac/sdk";
 * import { X402Signer } from "@tetrac/sdk/x402";
 *
 * const ttc = new TtcClient({
 *   x402: new X402Signer({ keypair: process.env.SOLANA_SECRET_KEY!, rpcUrl: process.env.SOLANA_RPC! }),
 * });
 * const oi = await ttc.markets.openInterest(); // pays $0.05, then requests
 * ```
 *
 * `TtcClient` accepts any {@link PaymentSigner} — this is one implementation, not
 * a requirement. Every paid request costs a fresh on-chain payment, because the
 * server records each signature and rejects replays.
 *
 * @packageDocumentation
 */

export { X402Signer } from "./signer.js";
export type { X402SignerOptions, X402PaymentReceipt, KeypairLike } from "./signer.js";
export type { PaymentSigner } from "../auth/index.js";
