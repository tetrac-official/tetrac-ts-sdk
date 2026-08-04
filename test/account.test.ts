import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
// Imported from the subpath, not the core entry — the core must not reach this
// module at all. See `src/crypto/index.ts`.
import {
  cryptoEsDecrypt,
  cryptoEsEncrypt,
  deriveApiKey,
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
  it("produces a 64-byte secret (128 hex) whose last 32 bytes are the public key", () => {
    const kp = generateSolanaKeypair();
    expect(isLowerHex(kp.secretKeyHex, 128)).toBe(true);
    const secret = Buffer.from(kp.secretKeyHex, "hex");
    const pubFromSecret = secret.subarray(32);
    expect(pubFromSecret.equals(new PublicKey(kp.publicKey).toBuffer())).toBe(true);
  });
  it("is unique per call", () => {
    expect(generateSolanaKeypair().publicKey).not.toBe(generateSolanaKeypair().publicKey);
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
