import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { TtcConfigError, X402Signer } from "../src/index.js";

/** Independent base58 encoder, used only to exercise the SDK's decoder. */
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Uint8Array): string {
  let digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i]! << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let k = 0; k < bytes.length && bytes[k] === 0; k++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]!];
  return out;
}

describe("X402Signer construction", () => {
  it("throws without a keypair", () => {
    // @ts-expect-error keypair is required
    expect(() => new X402Signer({ rpcUrl: "http://localhost:8899" })).toThrow(TtcConfigError);
  });

  it("throws without an rpcUrl or connection", () => {
    const kp = Keypair.generate();
    // @ts-expect-error rpcUrl/connection required
    expect(() => new X402Signer({ keypair: kp.secretKey })).toThrow(TtcConfigError);
  });

  it("accepts a Uint8Array secret key and exposes the payer", () => {
    const kp = Keypair.generate();
    const signer = new X402Signer({ keypair: kp.secretKey, rpcUrl: "http://localhost:8899" });
    expect(signer.payer).toBe(kp.publicKey.toBase58());
  });

  it("decodes a base58 secret key (round-trips with an independent encoder)", () => {
    const kp = Keypair.generate();
    const b58 = base58Encode(kp.secretKey);
    const signer = new X402Signer({ keypair: b58, rpcUrl: "http://localhost:8899" });
    expect(signer.payer).toBe(kp.publicKey.toBase58());
  });

  it("rejects an invalid base58 secret key", () => {
    expect(() => new X402Signer({ keypair: "not-valid-0OIl", rpcUrl: "http://localhost:8899" })).toThrow(TtcConfigError);
  });
});

describe("X402Signer header format", () => {
  it("produces an x402:<base64 json> header", async () => {
    const kp = Keypair.generate();
    const signer = new X402Signer({ keypair: kp.secretKey, rpcUrl: "http://localhost:8899" });

    // Stub the on-chain payment so the test stays offline.
    signer.pay = async () => ({ signature: "TESTSIG", payer: signer.payer, amount: "50000", timestamp: 1700000000000 });

    const header = await signer.createHeader();
    expect(header.startsWith("x402:")).toBe(true);

    const decoded = JSON.parse(Buffer.from(header.slice(5), "base64").toString("utf-8"));
    expect(decoded).toEqual({
      signature: "TESTSIG",
      payer: kp.publicKey.toBase58(),
      amount: "50000",
      timestamp: 1700000000000,
    });
  });
});
