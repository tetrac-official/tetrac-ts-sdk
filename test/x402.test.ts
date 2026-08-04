import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { TtcConfigError } from "../src/index.js";
// From the subpath, not the core entry — importing `X402Signer` from `../src/index.js`
// would mean the core still reaches Solana. `test/import-boundary.test.ts` asserts
// it does not; this import is the human-readable half of the same rule.
import { X402Signer } from "../src/x402/index.js";

/**
 * A fixed secret key and the payer it must produce.
 *
 * The 64 bytes are RFC 8032 Ed25519 TEST 1 (`seed || publicKey`), base58-encoded
 * — the "export private key" format Phantom emits. Pinning both sides catches a
 * base58 regression that a round-trip against our own encoder would not: this
 * file used to carry a hand-written encoder and check that the decoder undid it,
 * which passes just as happily when both are wrong in the same direction.
 *
 * The expected payer is the same public key `test/account.test.ts` derives from
 * the same seed through an entirely separate code path.
 */
const VECTOR_SECRET_KEY_B58 =
  "49W385L4rePHy6PAaQUovbD2aacgN4HsKXSMeUzRg4fmwXszN91JuMFrQRj3vMDpZuRF3ZknQBuRBoWQJEfXstMw";
const VECTOR_PAYER = "FVen3X669xLzsi6N2V91DoiyzHzg1uAgqiT8jZ9nS96Z";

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

  it("decodes a base58 secret key to the expected payer (fixed vector)", () => {
    const signer = new X402Signer({
      keypair: VECTOR_SECRET_KEY_B58,
      rpcUrl: "http://localhost:8899",
    });
    expect(signer.payer).toBe(VECTOR_PAYER);
  });

  it("tolerates surrounding whitespace in a pasted secret key", () => {
    const signer = new X402Signer({
      keypair: `  ${VECTOR_SECRET_KEY_B58}\n`,
      rpcUrl: "http://localhost:8899",
    });
    expect(signer.payer).toBe(VECTOR_PAYER);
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
