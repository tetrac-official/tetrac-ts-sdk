/**
 * Account crypto — wallet generation, key derivation, and CryptoES-compatible
 * encryption for a Tetrac account.
 *
 * This is a faithful port of the Tetrac rust CLI's `crypto.rs`, which in turn
 * matches the Tetrac web client. The schemes MUST stay byte-compatible or
 * accounts registered elsewhere cannot be decrypted / logged into here:
 *
 *   - apiKey       = PBKDF2-HMAC-SHA1(passkey, email.toLowerCase().trim(), 100k, 32B) → hex
 *   - hashedPasskey = SHA-256(passkey) → hex          (what the server stores)
 *   - private keys = CryptoES.AES.encrypt(plaintext, apiKey)  (OpenSSL "Salted__" / EVP-MD5)
 *   - solana/orderly = Ed25519 keypair (Solana 64-byte secret = seed||pubkey)
 *   - evm/evmSigning = secp256k1 keypair, address = keccak256(pubXY)[-20:]
 *
 * Every one of those is pinned by a fixed vector in `test/account.test.ts` —
 * three of them published independently of this project. Those vectors are the
 * contract; they survived the migration described below unchanged, and any
 * future change of implementation must leave them untouched.
 *
 * These are primitives, not an auth flow. Account registration and login are
 * served by `@tetrac/login-sdk`; this module exists so a CLI, a server, or a
 * browser can *decrypt* a wallet blob it already holds, or reproduce the
 * derivations for cross-checking. Most callers want `cryptoEsDecrypt` +
 * `deriveApiKey`.
 *
 * ISOMORPHIC. Formerly Node-only: it used `node:crypto` for PBKDF2/AES/secp256k1
 * and `@solana/web3.js` purely to call `Keypair.generate()`. Both are gone,
 * replaced by audited `@noble/*` primitives plus `crypto.getRandomValues`, so
 * this runs unmodified in a browser. It stays behind the `@tetrac/sdk/crypto`
 * subpath because most consumers never need it — not because it needs Node.
 */

import { cbc } from "@noble/ciphers/aes.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
// @noble/hashes v2 exports subpaths with explicit `.js` extensions.
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { base58, base64, base64urlnopad } from "@scure/base";
import { TtcConfigError } from "../errors.js";

// ── Wallet shapes ─────────────────────────────────────────────────────────────

/** An Ed25519 keypair in Solana/Orderly format. */
export interface GeneratedSolanaKeypair {
  /** Base58 public key (the on-chain address). */
  publicKey: string;
  /** Hex of the 64-byte Solana secret key (`seed || publicKey`). */
  secretKeyHex: string;
}

/** A secp256k1 wallet in EVM/Ethereum format. */
export interface GeneratedEvmWallet {
  /** `0x` + 40 hex chars. */
  address: string;
  /** `0x` + 64 hex chars. */
  privateKey: string;
}

// ── Randomness ────────────────────────────────────────────────────────────────

/**
 * Cryptographically strong random bytes, from whichever CSPRNG the runtime has.
 *
 * `globalThis.crypto` is standard in browsers, Node 19+, Deno, Bun, and edge
 * runtimes. Absence means there is no secure source available, and generating a
 * key from a weak one is far worse than refusing to generate one at all.
 */
function randomBytes(length: number): Uint8Array {
  const webcrypto = globalThis.crypto;
  if (!webcrypto?.getRandomValues) {
    throw new TtcConfigError(
      "No Web Crypto API available: `globalThis.crypto.getRandomValues` is required to " +
        "generate keys securely. Upgrade to Node 19+ or run in a browser/edge runtime.",
    );
  }
  return webcrypto.getRandomValues(new Uint8Array(length));
}

// ── Key derivation & hashing ──────────────────────────────────────────────────

/**
 * Derive the client-side apiKey used to encrypt/decrypt wallet blobs.
 * PBKDF2-HMAC-SHA1(passkey, email.toLowerCase().trim(), 100_000, 32 bytes) → 64-char hex.
 *
 * SHA-1 and the iteration count are inherited wire parameters, not a fresh
 * choice — see `audit.md`. They cannot be raised without orphaning the wallets
 * of every account that already exists.
 *
 * Synchronous, and ~100k iterations of HMAC-SHA1 is not free: expect a few
 * hundred milliseconds. Calling this on a browser's main thread will jank the
 * UI; do it in a worker, or off the interaction path.
 */
export function deriveApiKey(passkey: string, email: string): string {
  return bytesToHex(
    pbkdf2(sha1, utf8ToBytes(passkey), utf8ToBytes(email.toLowerCase().trim()), {
      c: 100_000,
      dkLen: 32,
    }),
  );
}

/** Hash the passkey the way the server stores it: SHA-256(passkey) → 64-char hex. */
export function hashPasskeyForServer(passkey: string): string {
  return bytesToHex(sha256(utf8ToBytes(passkey)));
}

// ── Wallet generation ─────────────────────────────────────────────────────────

/**
 * Generate an Ed25519 keypair in Solana/Orderly format (64-byte secret = seed||pubkey).
 *
 * @param seed Optional fixed 32-byte seed. Exists so the derivation can be
 *   pinned to a published test vector — these bytes decrypt real wallets, so
 *   "it round-trips with itself" is not sufficient assurance. Omit it for
 *   real key generation; a random seed is drawn from the platform CSPRNG.
 */
export function generateSolanaKeypair(seed?: Uint8Array): GeneratedSolanaKeypair {
  if (seed !== undefined && seed.length !== 32) {
    throw new TtcConfigError(`Solana seed must be exactly 32 bytes, received ${seed.length}.`);
  }
  const secretSeed = seed ?? randomBytes(32);
  const publicKey = ed25519.getPublicKey(secretSeed);
  return {
    publicKey: base58.encode(publicKey),
    // Solana's "secret key" is the 32-byte seed followed by the 32-byte public key.
    secretKeyHex: bytesToHex(concatBytes(secretSeed, publicKey)),
  };
}

/** Normalize a private key given as `0x`-hex, bare hex, or bytes into 32 bytes. */
function toPrivateKeyBytes(privateKey: string | Uint8Array): Uint8Array {
  if (typeof privateKey !== "string") {
    if (privateKey.length !== 32) {
      throw new TtcConfigError(`EVM private key must be 32 bytes, received ${privateKey.length}.`);
    }
    return privateKey;
  }
  const hex = privateKey.startsWith("0x") ? privateKey.slice(2) : privateKey;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new TtcConfigError("EVM private key must be 64 hex characters (32 bytes).");
  }
  return hexToBytes(hex.toLowerCase());
}

/**
 * Derive the Ethereum address for a secp256k1 private key:
 * `keccak256(uncompressedPubKey[1:])[-20:]`, lowercase, `0x`-prefixed.
 *
 * Split out of {@link generateEvmWallet} so the derivation can be tested against
 * a published key/address vector — the generator alone produces random output,
 * which no fixed assertion can check.
 */
export function evmAddressFromPrivateKey(privateKey: string | Uint8Array): string {
  // `false` = uncompressed encoding (0x04 || X(32) || Y(32)); drop the prefix byte.
  const pubXY = secp256k1.getPublicKey(toPrivateKeyBytes(privateKey), false).subarray(1);
  return "0x" + bytesToHex(keccak_256(pubXY)).slice(-40);
}

/** Generate a secp256k1 keypair and derive its Ethereum address (EVM / Vest format). */
export function generateEvmWallet(): GeneratedEvmWallet {
  // Rejection-samples until the scalar is in [1, n) — a raw 32 random bytes is
  // not necessarily a valid secp256k1 key.
  const priv = secp256k1.utils.randomSecretKey();
  return { address: evmAddressFromPrivateKey(priv), privateKey: "0x" + bytesToHex(priv) };
}

// ── CryptoES (OpenSSL EVP) AES-256-CBC ──────────────────────────────────────────

/**
 * OpenSSL EVP_BytesToKey with MD5, 1 iteration → 32-byte key + 16-byte IV.
 * Matches CryptoJS/CryptoES `AES.encrypt(msg, passphrase)` key derivation.
 */
function evpBytesToKey(password: Uint8Array, salt: Uint8Array): { key: Uint8Array; iv: Uint8Array } {
  const d1 = md5(concatBytes(password, salt));
  const d2 = md5(concatBytes(d1, password, salt));
  const d3 = md5(concatBytes(d2, password, salt));
  return { key: concatBytes(d1, d2), iv: d3 };
}

const SALTED_PREFIX = /* "Salted__" */ utf8ToBytes("Salted__");

/**
 * Encrypt with the OpenSSL "Salted__" format, equivalent to
 * `CryptoES.AES.encrypt(plaintext, apiKey).toString()`.
 * Output (base64): "Salted__" || salt(8) || AES-256-CBC(PKCS7(plaintext)).
 */
export function cryptoEsEncrypt(plaintext: string, apiKey: string): string {
  const salt = randomBytes(8);
  const { key, iv } = evpBytesToKey(utf8ToBytes(apiKey), salt);
  // `cbc` applies PKCS#7 padding by default, matching OpenSSL.
  const body = cbc(key, iv).encrypt(utf8ToBytes(plaintext));
  return base64.encode(concatBytes(SALTED_PREFIX, salt, body));
}

/**
 * Decrypt a CryptoES / OpenSSL "Salted__" ciphertext produced by
 * {@link cryptoEsEncrypt} (or the web client). Useful for recovering a wallet's
 * private key from a stored blob given the apiKey.
 */
export function cryptoEsDecrypt(ciphertextBase64: string, apiKey: string): string {
  let raw: Uint8Array;
  try {
    raw = base64.decode(ciphertextBase64);
  } catch (cause) {
    throw new TtcConfigError("Ciphertext is not valid base64.", { cause });
  }
  if (raw.length < 16 || !SALTED_PREFIX.every((byte, i) => raw[i] === byte)) {
    throw new TtcConfigError("Ciphertext is not in OpenSSL/CryptoES 'Salted__' format.");
  }
  const { key, iv } = evpBytesToKey(utf8ToBytes(apiKey), raw.subarray(8, 16));
  return new TextDecoder().decode(cbc(key, iv).decrypt(raw.subarray(16)));
}

// ── Misc ────────────────────────────────────────────────────────────────────────

/** Generate a random 64-char hex passkey (256 bits). */
export function randomPasskey(): string {
  return bytesToHex(randomBytes(32));
}

/** Generate a throwaway email `<base64url>@d<days>.box` (matches the rust CLI). */
export function generateEmail(): string {
  const random = base64urlnopad.encode(randomBytes(24));
  const days = Math.floor(Date.now() / 86_400_000);
  return `${random}@d${days}.box`;
}
