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
 * These are primitives, not an auth flow. Account registration and login are
 * served by `@tetrac/login-sdk`; this module exists so a CLI or server can
 * *decrypt* a wallet blob it already holds, or reproduce the derivations for
 * cross-checking. What remains useful here is `cryptoEsDecrypt` + `deriveApiKey`.
 *
 * NODE ONLY, and reachable only via the `@tetrac/sdk/crypto` subpath: it imports
 * `node:crypto` and `@solana/web3.js`. Nothing under the package's main entry
 * may import this file — that is what lets `@tetrac/sdk` bundle for a browser
 * with no aliases and no polyfills.
 */

import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  pbkdf2Sync,
  randomBytes,
} from "node:crypto";
// @noble/hashes v2 exports subpaths with explicit `.js` extensions.
import { keccak_256 } from "@noble/hashes/sha3.js";
import { Keypair } from "@solana/web3.js";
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

// ── Key derivation & hashing ──────────────────────────────────────────────────

/**
 * Derive the client-side apiKey used to encrypt/decrypt wallet blobs.
 * PBKDF2-HMAC-SHA1(passkey, email.toLowerCase().trim(), 100_000, 32 bytes) → 64-char hex.
 */
export function deriveApiKey(passkey: string, email: string): string {
  return pbkdf2Sync(
    Buffer.from(passkey, "utf-8"),
    Buffer.from(email.toLowerCase().trim(), "utf-8"),
    100_000,
    32,
    "sha1",
  ).toString("hex");
}

/** Hash the passkey the way the server stores it: SHA-256(passkey) → 64-char hex. */
export function hashPasskeyForServer(passkey: string): string {
  return createHash("sha256").update(passkey, "utf-8").digest("hex");
}

// ── Wallet generation ─────────────────────────────────────────────────────────

/** Generate an Ed25519 keypair in Solana/Orderly format (64-byte secret = seed||pubkey). */
export function generateSolanaKeypair(): GeneratedSolanaKeypair {
  const kp = Keypair.generate();
  return {
    publicKey: kp.publicKey.toBase58(),
    secretKeyHex: Buffer.from(kp.secretKey).toString("hex"),
  };
}

/** Generate a secp256k1 keypair and derive its Ethereum address (EVM / Vest format). */
export function generateEvmWallet(): GeneratedEvmWallet {
  const ecdh = createECDH("secp256k1");
  ecdh.generateKeys();

  // getPrivateKey() can drop leading zero bytes — left-pad to a fixed 32 bytes.
  let priv = ecdh.getPrivateKey();
  if (priv.length < 32) priv = Buffer.concat([Buffer.alloc(32 - priv.length), priv]);

  // Default format is uncompressed (0x04 || X(32) || Y(32)); drop the prefix byte.
  const pubXY = ecdh.getPublicKey().subarray(1);
  const address = "0x" + Buffer.from(keccak_256(pubXY)).subarray(-20).toString("hex");

  return { address, privateKey: "0x" + priv.toString("hex") };
}

// ── CryptoES (OpenSSL EVP) AES-256-CBC ──────────────────────────────────────────

/**
 * OpenSSL EVP_BytesToKey with MD5, 1 iteration → 32-byte key + 16-byte IV.
 * Matches CryptoJS/CryptoES `AES.encrypt(msg, passphrase)` key derivation.
 */
function evpBytesToKey(password: Buffer, salt: Buffer): { key: Buffer; iv: Buffer } {
  const md5 = (buf: Buffer) => createHash("md5").update(buf).digest();
  const d1 = md5(Buffer.concat([password, salt]));
  const d2 = md5(Buffer.concat([d1, password, salt]));
  const d3 = md5(Buffer.concat([d2, password, salt]));
  return { key: Buffer.concat([d1, d2]), iv: d3 };
}

/**
 * Encrypt with the OpenSSL "Salted__" format, equivalent to
 * `CryptoES.AES.encrypt(plaintext, apiKey).toString()`.
 * Output (base64): "Salted__" || salt(8) || AES-256-CBC(PKCS7(plaintext)).
 */
export function cryptoEsEncrypt(plaintext: string, apiKey: string): string {
  const salt = randomBytes(8);
  const { key, iv } = evpBytesToKey(Buffer.from(apiKey, "utf-8"), salt);
  const cipher = createCipheriv("aes-256-cbc", key, iv);
  const body = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf-8")), cipher.final()]);
  return Buffer.concat([Buffer.from("Salted__", "utf-8"), salt, body]).toString("base64");
}

/**
 * Decrypt a CryptoES / OpenSSL "Salted__" ciphertext produced by
 * {@link cryptoEsEncrypt} (or the web client). Useful for recovering a wallet's
 * private key from a stored blob given the apiKey.
 */
export function cryptoEsDecrypt(ciphertextBase64: string, apiKey: string): string {
  const raw = Buffer.from(ciphertextBase64, "base64");
  if (raw.length < 16 || raw.subarray(0, 8).toString("utf-8") !== "Salted__") {
    throw new TtcConfigError("Ciphertext is not in OpenSSL/CryptoES 'Salted__' format.");
  }
  const salt = raw.subarray(8, 16);
  const { key, iv } = evpBytesToKey(Buffer.from(apiKey, "utf-8"), salt);
  const decipher = createDecipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString("utf-8");
}

// ── Misc ────────────────────────────────────────────────────────────────────────

/** Generate a random 64-char hex passkey (256 bits). */
export function randomPasskey(): string {
  return randomBytes(32).toString("hex");
}

/** Generate a throwaway email `<base64url>@d<days>.box` (matches the rust CLI). */
export function generateEmail(): string {
  const random = randomBytes(24).toString("base64url");
  const days = Math.floor(Date.now() / 86_400_000);
  return `${random}@d${days}.box`;
}
