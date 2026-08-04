/**
 * `@tetrac/sdk/crypto` — Tetrac account crypto primitives. **Node only.**
 *
 * Kept out of the package's main entry on purpose. These functions need
 * `node:crypto` and `@solana/web3.js`; importing them from the core would drag
 * a Node built-in into every browser bundle, which is the exact problem this
 * subpath exists to prevent. Import them explicitly when you are on Node:
 *
 * ```ts
 * import { cryptoEsDecrypt, deriveApiKey } from "@tetrac/sdk/crypto";
 *
 * const apiKey = deriveApiKey(passkey, email);
 * const solanaSecret = cryptoEsDecrypt(storedBlob, apiKey);
 * ```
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
  cryptoEsEncrypt,
  cryptoEsDecrypt,
  randomPasskey,
  generateEmail,
  type GeneratedSolanaKeypair,
  type GeneratedEvmWallet,
} from "./account.js";
