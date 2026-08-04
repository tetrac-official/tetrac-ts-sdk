/**
 * `X402Signer.pay()` — the code path that moves real USDC.
 *
 * Until this file existed it had **no coverage at all**: every other x402 test
 * either constructs the signer or stubs `pay()` wholesale, so the transfer
 * instruction itself was never asserted. That is the wrong thing to leave
 * untested, because the failure modes are silent and expensive:
 *
 *   - paying the treasury's **wallet** instead of its **associated token
 *     account** — an SPL transfer to a system account fails, or worse lands
 *     somewhere unrecoverable;
 *   - an amount off by a factor of 10^6, because USDC is quoted in microUSDC
 *     ($0.05 = 50000, not 0.05 and not 50000000);
 *   - a decimals mismatch, which `transferChecked` exists specifically to catch;
 *   - signing with the wrong authority.
 *
 * None of those throw during construction, and all of them cost money.
 *
 * `sendAndConfirmTransaction` is mocked so nothing touches the network; the
 * assertions decode the instruction that *would* have been broadcast.
 */

import {
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  decodeTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { X402 } from "../src/index.js";
import { TtcPaymentError } from "../src/index.js";
import { X402Signer } from "../src/x402/index.js";

vi.mock("@solana/web3.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@solana/web3.js")>()),
  sendAndConfirmTransaction: vi.fn(),
}));

const sendMock = vi.mocked(sendAndConfirmTransaction);

const BLOCKHASH = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SIGNATURE = "5".repeat(64);

/** A Connection stand-in with only the methods `pay()` actually reaches. */
function fakeConnection(overrides: Record<string, unknown> = {}) {
  return {
    getLatestBlockhash: vi.fn(async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 1 })),
    ...overrides,
  } as never;
}

function makeSigner(overrides: Record<string, unknown> = {}) {
  const keypair = Keypair.generate();
  const signer = new X402Signer({
    keypair,
    connection: fakeConnection(),
    ...overrides,
  });
  return { signer, keypair };
}

beforeEach(() => {
  sendMock.mockReset();
  sendMock.mockResolvedValue(SIGNATURE);
});

describe("X402Signer.pay — the transfer instruction", () => {
  it("transfers the exact treasury amount, to the treasury's TOKEN ACCOUNT", async () => {
    const { signer, keypair } = makeSigner();
    await signer.pay();

    const transaction = sendMock.mock.calls[0]![1] as Transaction;
    expect(transaction.instructions).toHaveLength(1);

    const decoded = decodeTransferCheckedInstruction(transaction.instructions[0]!, TOKEN_PROGRAM_ID);
    const mint = new PublicKey(X402.asset);

    // Destination MUST be the treasury's associated token account, never the
    // treasury wallet address itself. This is the single most expensive thing to
    // get wrong in this file.
    expect(decoded.keys.destination.pubkey.toBase58()).toBe(
      getAssociatedTokenAddressSync(mint, new PublicKey(X402.payTo), true).toBase58(),
    );
    expect(decoded.keys.destination.pubkey.toBase58()).not.toBe(X402.payTo);

    // Source is the payer's own ATA, and the payer signs as authority.
    expect(decoded.keys.source.pubkey.toBase58()).toBe(
      getAssociatedTokenAddressSync(mint, keypair.publicKey, true).toBase58(),
    );
    expect(decoded.keys.owner.pubkey.toBase58()).toBe(keypair.publicKey.toBase58());

    // $0.05 USDC = 50_000 microUSDC at 6 decimals. transferChecked verifies the
    // decimals on-chain, which is exactly why it is used over plain transfer.
    expect(decoded.data.amount).toBe(50_000n);
    expect(decoded.data.decimals).toBe(6);
    expect(decoded.keys.mint.pubkey.toBase58()).toBe(X402.asset);
  });

  it("sets the fee payer and a fresh blockhash before sending", async () => {
    const { signer, keypair } = makeSigner();
    await signer.pay();

    const transaction = sendMock.mock.calls[0]![1] as Transaction;
    expect(transaction.feePayer?.toBase58()).toBe(keypair.publicKey.toBase58());
    expect(transaction.recentBlockhash).toBe(BLOCKHASH);
    // Signed by the funding wallet, and only it.
    expect(sendMock.mock.calls[0]![2]).toEqual([keypair]);
  });

  it("honours overridden amount, decimals, asset and treasury", async () => {
    const asset = "So11111111111111111111111111111111111111112"; // wSOL
    const payTo = Keypair.generate().publicKey.toBase58();
    const { signer } = makeSigner({ amount: "123", decimals: 9, asset, payTo });
    await signer.pay();

    const decoded = decodeTransferCheckedInstruction(
      (sendMock.mock.calls[0]![1] as Transaction).instructions[0]!,
      TOKEN_PROGRAM_ID,
    );
    expect(decoded.data.amount).toBe(123n);
    expect(decoded.data.decimals).toBe(9);
    expect(decoded.keys.mint.pubkey.toBase58()).toBe(asset);
    expect(decoded.keys.destination.pubkey.toBase58()).toBe(
      getAssociatedTokenAddressSync(new PublicKey(asset), new PublicKey(payTo), true).toBase58(),
    );
  });
});

describe("X402Signer.pay — receipt and callbacks", () => {
  it("returns a receipt carrying the real signature and payer", async () => {
    const { signer, keypair } = makeSigner();
    const receipt = await signer.pay();

    expect(receipt.signature).toBe(SIGNATURE);
    expect(receipt.payer).toBe(keypair.publicKey.toBase58());
    expect(receipt.amount).toBe(X402.amount);
    expect(receipt.timestamp).toBeGreaterThan(0);
  });

  it("invokes onPayment exactly once, after the transfer confirms", async () => {
    const onPayment = vi.fn();
    const { signer } = makeSigner({ onPayment });
    const receipt = await signer.pay();

    expect(onPayment).toHaveBeenCalledTimes(1);
    expect(onPayment).toHaveBeenCalledWith(receipt);
  });

  it("does NOT invoke onPayment when the transfer fails", async () => {
    // A spend callback that fires on a failed payment would corrupt any ledger
    // built on top of it.
    const onPayment = vi.fn();
    sendMock.mockRejectedValueOnce(new Error("blockhash not found"));
    const { signer } = makeSigner({ onPayment });

    await expect(signer.pay()).rejects.toThrow(TtcPaymentError);
    expect(onPayment).not.toHaveBeenCalled();
  });

  it("createHeader encodes the receipt of a real payment", async () => {
    const { signer, keypair } = makeSigner();
    const header = await signer.createHeader();

    expect(header.startsWith("x402:")).toBe(true);
    const decoded = JSON.parse(Buffer.from(header.slice(5), "base64").toString("utf-8"));
    expect(decoded).toMatchObject({ signature: SIGNATURE, payer: keypair.publicKey.toBase58(), amount: "50000" });
  });

  it("mints a fresh payment per header — the server rejects replays", async () => {
    const { signer } = makeSigner();
    sendMock.mockResolvedValueOnce("SIG_ONE").mockResolvedValueOnce("SIG_TWO");

    const first = await signer.createHeader();
    const second = await signer.createHeader();

    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(first).not.toBe(second);
  });
});

describe("X402Signer.pay — failures are typed, not raw", () => {
  it("wraps a send failure in TtcPaymentError and keeps the cause", async () => {
    const cause = new Error("insufficient funds for rent");
    // Not `...Once`: this test asserts twice, and a one-shot rejection would let
    // the second call succeed.
    sendMock.mockRejectedValue(cause);
    const { signer } = makeSigner();

    await expect(signer.pay()).rejects.toMatchObject({
      name: "TtcPaymentError",
      cause,
    });
    // The venue's own message survives into the wrapper, so a caller can act on it.
    await expect(signer.pay()).rejects.toThrow(/insufficient funds for rent/);
  });

  it("wraps a blockhash fetch failure too", async () => {
    const { signer } = makeSigner({
      connection: fakeConnection({
        getLatestBlockhash: vi.fn(async () => {
          throw new Error("RPC 429");
        }),
      }),
    });
    await expect(signer.pay()).rejects.toThrow(TtcPaymentError);
    // Nothing was broadcast.
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed treasury address before spending anything", async () => {
    const { signer } = makeSigner({ payTo: "not-a-valid-pubkey" });
    await expect(signer.pay()).rejects.toThrow();
    expect(sendMock).not.toHaveBeenCalled();
  });
});
