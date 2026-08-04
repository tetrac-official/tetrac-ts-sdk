import { describe, expect, it } from "vitest";
// Imported from the subpath, not the core entry — the core must not reach this
// module at all. See `src/crypto/index.ts`.
import {
  cryptoEsDecrypt,
  cryptoEsEncrypt,
  deriveApiKey,
  evmAddressFromPrivateKey,
  generateEmail,
  generateEvmWallet,
  generateSolanaKeypair,
  hashPasskeyForServer,
  randomPasskey,
} from "../src/crypto/index.js";

const isLowerHex = (s: string, len?: number) =>
  /^[0-9a-f]+$/.test(s) && (len === undefined || s.length === len);

describe("deriveApiKey (PBKDF2-SHA1, matches rust crypto.rs)", () => {
  it("is deterministic and 64-char lowercase hex", () => {
    expect(deriveApiKey("hunter2", "alice@example.com")).toBe(deriveApiKey("hunter2", "alice@example.com"));
    expect(isLowerHex(deriveApiKey("pk", "a@b.com"), 64)).toBe(true);
  });
  it("normalizes the email (lowercase + trim)", () => {
    const canonical = deriveApiKey("pk", "alice@example.com");
    expect(deriveApiKey("pk", "ALICE@EXAMPLE.COM")).toBe(canonical);
    expect(deriveApiKey("pk", "  Alice@Example.com  ")).toBe(canonical);
  });
  it("differs for different passkeys / emails", () => {
    expect(deriveApiKey("pk-one", "a@b.com")).not.toBe(deriveApiKey("pk-two", "a@b.com"));
    expect(deriveApiKey("pk", "a@b.com")).not.toBe(deriveApiKey("pk", "c@d.com"));
  });
});

describe("hashPasskeyForServer (SHA-256)", () => {
  it("matches the FIPS 180-4 vector for 'abc'", () => {
    expect(hashPasskeyForServer("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("generateSolanaKeypair", () => {
  it("produces a 64-byte secret (128 hex) that is seed || publicKey", () => {
    const kp = generateSolanaKeypair();
    expect(isLowerHex(kp.secretKeyHex, 128)).toBe(true);
    // Re-derive from the secret's own first 32 bytes: if the tail really is the
    // public key for that seed, the seeded path reproduces the whole record.
    // Checked without decoding base58 here on purpose — the exact base58 output
    // is pinned by the RFC 8032 vector below, so this stays independent of it.
    const seed = Buffer.from(kp.secretKeyHex.slice(0, 64), "hex");
    expect(generateSolanaKeypair(seed)).toEqual(kp);
  });
  it("is unique per call", () => {
    expect(generateSolanaKeypair().publicKey).not.toBe(generateSolanaKeypair().publicKey);
  });
  it("rejects a seed that is not 32 bytes", () => {
    expect(() => generateSolanaKeypair(new Uint8Array(31))).toThrow(/32 bytes/);
  });
});

describe("generateEvmWallet", () => {
  it("produces a well-formed address + private key", () => {
    const w = generateEvmWallet();
    expect(w.address).toMatch(/^0x[0-9a-f]{40}$/);
    expect(w.privateKey).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("is unique per call", () => {
    expect(generateEvmWallet().address).not.toBe(generateEvmWallet().address);
  });
});

describe("cryptoEsEncrypt / cryptoEsDecrypt (OpenSSL 'Salted__')", () => {
  it("emits a Salted__ base64 blob with a random salt", () => {
    const a = cryptoEsEncrypt("payload", "key");
    const b = cryptoEsEncrypt("payload", "key");
    expect(a).not.toBe(b); // random salt
    const raw = Buffer.from(a, "base64");
    expect(raw.subarray(0, 8).toString("utf-8")).toBe("Salted__");
  });
  it("round-trips (incl. long and empty payloads)", () => {
    for (const pt of ["", "private-key-payload-12345", "x".repeat(100)]) {
      expect(cryptoEsDecrypt(cryptoEsEncrypt(pt, "k"), "k")).toBe(pt);
    }
  });
  it("does not recover plaintext with the wrong key", () => {
    const ct = cryptoEsEncrypt("secret", "right");
    let recovered: string | null = null;
    try {
      recovered = cryptoEsDecrypt(ct, "wrong");
    } catch {
      recovered = null; // padding error is the expected common case
    }
    expect(recovered).not.toBe("secret");
  });
  it("decrypts a real openssl-produced vector (CryptoES/EVP cross-compatibility)", () => {
    // Produced by: printf 'hello-ttc' | openssl enc -aes-256-cbc -md md5 -salt -pass pass:test-key -a -A
    // This is the exact format CryptoES.AES.encrypt(msg, passphrase) emits.
    const VECTOR = "U2FsdGVkX19CDqgG6xfDCnNl8F6zpBs81w0MStTJC9Q=";
    expect(cryptoEsDecrypt(VECTOR, "test-key")).toBe("hello-ttc");
  });
});

describe("generateEmail / randomPasskey", () => {
  it("emits the throwaway email shape and a 64-hex passkey", () => {
    expect(generateEmail()).toMatch(/^[A-Za-z0-9_-]+@d\d+\.box$/);
    expect(isLowerHex(randomPasskey(), 64)).toBe(true);
  });
});

/**
 * Known-answer vectors — the wire contract.
 *
 * Every other test in this file is self-referential: it checks that the module
 * agrees with itself (deterministic, round-trips, differs across inputs). All of
 * them would still pass if the underlying primitive were swapped for a *different
 * but internally consistent* one — and the output of `deriveApiKey` is what
 * decrypts every existing account's wallets. A silent change there is
 * unrecoverable data loss, not a failing build.
 *
 * These assertions are therefore pinned to fixed values, three of them published
 * independently of this project (RFC 8032, FIPS 180-4, a long-standing Ethereum
 * key/address pair, and an `openssl enc` output). They must survive any change of
 * implementation — including the migration off `node:crypto` — unchanged.
 *
 * If one of these fails, do not update the expectation. The implementation is
 * wrong, or byte-compatibility with existing accounts has been broken.
 */
describe("known-answer vectors (byte-compatibility contract)", () => {
  it("deriveApiKey — PBKDF2-HMAC-SHA1, 100k iterations, 32 bytes", () => {
    expect(deriveApiKey("hunter2", "alice@example.com")).toBe(
      "fb8e7067bcd11da66562d80bd6a826ea02c61e404f083d674e504ea67d3fa768",
    );
  });

  it("hashPasskeyForServer — FIPS 180-4 SHA-256 vector for 'abc'", () => {
    expect(hashPasskeyForServer("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("generateSolanaKeypair — RFC 8032 Ed25519 TEST 1 seed", () => {
    const seed = Buffer.from(
      "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
      "hex",
    );
    expect(generateSolanaKeypair(seed)).toEqual({
      // RFC 8032 gives this public key in hex; base58 is Solana's encoding of it.
      publicKey: "FVen3X669xLzsi6N2V91DoiyzHzg1uAgqiT8jZ9nS96Z",
      secretKeyHex:
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60" +
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
    });
  });

  it("evmAddressFromPrivateKey — published secp256k1 key/address pair", () => {
    const address = "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23";
    expect(
      evmAddressFromPrivateKey(
        "0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318",
      ),
    ).toBe(address);
    // Same key without the 0x prefix, and as raw bytes.
    expect(
      evmAddressFromPrivateKey(
        "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318",
      ),
    ).toBe(address);
    expect(
      evmAddressFromPrivateKey(
        Uint8Array.from(
          Buffer.from("4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318", "hex"),
        ),
      ),
    ).toBe(address);
  });

  it("evmAddressFromPrivateKey — rejects malformed keys", () => {
    expect(() => evmAddressFromPrivateKey("0xdeadbeef")).toThrow(/64 hex/);
    expect(() => evmAddressFromPrivateKey(new Uint8Array(31))).toThrow(/32 bytes/);
  });

  it("generateEvmWallet — address is the derivation of its own private key", () => {
    const w = generateEvmWallet();
    expect(evmAddressFromPrivateKey(w.privateKey)).toBe(w.address);
  });

  it("cryptoEsDecrypt — real `openssl enc -aes-256-cbc -md md5` output", () => {
    // printf 'hello-ttc' | openssl enc -aes-256-cbc -md md5 -salt -pass pass:test-key -a -A
    expect(cryptoEsDecrypt("U2FsdGVkX19CDqgG6xfDCnNl8F6zpBs81w0MStTJC9Q=", "test-key")).toBe(
      "hello-ttc",
    );
  });
});
