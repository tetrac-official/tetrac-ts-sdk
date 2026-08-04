/**
 * `@tetrac/sdk/crypto` — Tetrac account crypto primitives. **Isomorphic.**
 *
 * ```ts
 * import { cryptoEsDecrypt, deriveApiKey } from "@tetrac/sdk/crypto";
 *
 * const apiKey = deriveApiKey(passkey, email);
 * const solanaSecret = cryptoEsDecrypt(storedBlob, apiKey);
 * ```
 *
 * Runs anywhere with Web Crypto (browser, Node 19+, Deno, Bun, edge). It is a
 * subpath rather than part of the core entry because most consumers never need
 * it, not because it needs Node — `deriveApiKey` in particular is a deliberate
 * ~100k-iteration PBKDF2 and has no business in a bundle that only reads
 * tickers.
 *
 * `deriveApiKey` is synchronous and takes a few hundred milliseconds. In a UI,
 * run it in a worker or off the interaction path.
 *
 * Account registration and login are **not** here — they are served by
 * `@tetrac/login-sdk`. See the README's auth section.
 *
 * @packageDocumentation
 */

export {
  deriveApiKey,
  hashPasskeyForServer,
  generateSolanaKeypair,
  generateEvmWallet,
  evmAddressFromPrivateKey,
  cryptoEsEncrypt,
  cryptoEsDecrypt,
  randomPasskey,
  generateEmail,
  type GeneratedSolanaKeypair,
  type GeneratedEvmWallet,
} from "./account.js";
