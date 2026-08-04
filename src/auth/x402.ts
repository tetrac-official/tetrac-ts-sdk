/**
 * x402 micropayment signer.
 *
 * Each paid Tetracendpoint costs $0.05 USDC on Solana mainnet. To authorize a
 * single request the client sends an on-chain USDC transfer to the Tetractreasury
 * and then presents proof of it in the `x-x402-payment` header, formatted as:
 *
 *   x402:<base64( JSON{ signature, payer, amount, timestamp } )>
 *
 * The server fetches the transaction, confirms the treasury received the
 * expected amount within the timeout window, and records the signature so it
 * cannot be replayed. Because of that replay protection a fresh payment is
 * required for every paid request.
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
  type Commitment,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { X402 } from "../config.js";
import { TtcConfigError, TtcPaymentError } from "../errors.js";

/** Accepted forms of a Solana secret key. */
export type KeypairLike =
  | Keypair
  /** 64-byte secret key. */
  | Uint8Array
  /** Solana CLI keygen array. */
  | number[]
  /** Base58-encoded secret key (Phantom "export private key" format). */
  | string;

/** Receipt returned after a successful on-chain payment. */
export interface X402PaymentReceipt {
  /** Solana transaction signature. */
  signature: string;
  /** Payer wallet (base58). */
  payer: string;
  /** Amount paid, in the asset's smallest unit (microUSDC). */
  amount: string;
  /** Epoch milliseconds the payment was made. */
  timestamp: number;
}

/** Options for {@link X402Signer}. */
export interface X402SignerOptions {
  /** Wallet that funds the micropayments. Must hold USDC + a little SOL for fees. */
  keypair: KeypairLike;
  /**
   * Solana RPC endpoint. Required unless you pass a pre-built `connection`.
   * Use a mainnet RPC you trust — public endpoints are heavily rate limited.
   */
  rpcUrl?: string;
  /** Pre-built connection (takes precedence over `rpcUrl`). */
  connection?: Connection;
  /** Treasury address. Defaults to the published Tetractreasury. */
  payTo?: string;
  /** Payment asset mint. Defaults to USDC. */
  asset?: string;
  /** Amount in the asset's smallest unit. Defaults to `"50000"` ($0.05 USDC). */
  amount?: string;
  /** Asset decimals. Defaults to 6 (USDC). */
  decimals?: number;
  /** Confirmation commitment. Defaults to `"confirmed"`. */
  commitment?: Commitment;
  /** Invoked after each successful payment — useful for logging spend. */
  onPayment?: (receipt: X402PaymentReceipt) => void;
}

const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decode a base58 string to bytes (no external dependency). */
function base58Decode(input: string): Uint8Array {
  const map = new Map<string, number>();
  for (let i = 0; i < B58_ALPHABET.length; i++) map.set(B58_ALPHABET[i]!, i);

  const bytes: number[] = [];
  for (const char of input) {
    const value = map.get(char);
    if (value === undefined) {
      throw new TtcConfigError(`Invalid base58 character in secret key: "${char}"`);
    }
    let carry = value;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j]! * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // Each leading "1" in base58 maps to a leading zero byte.
  for (let k = 0; k < input.length && input[k] === "1"; k++) bytes.push(0);
  return Uint8Array.from(bytes.reverse());
}

/** Normalize the various accepted secret-key forms into a {@link Keypair}. */
function resolveKeypair(value: KeypairLike): Keypair {
  if (value instanceof Keypair) return value;
  try {
    if (typeof value === "string") return Keypair.fromSecretKey(base58Decode(value.trim()));
    if (Array.isArray(value)) return Keypair.fromSecretKey(Uint8Array.from(value));
    if (value instanceof Uint8Array) return Keypair.fromSecretKey(value);
  } catch (cause) {
    throw new TtcConfigError(`Failed to load Solana keypair from secret key: ${(cause as Error).message}`, { cause });
  }
  throw new TtcConfigError("x402 keypair must be a Keypair, Uint8Array, number[], or base58 string.");
}

/** Encode a UTF-8 string to base64 in both Node and browser runtimes. */
function toBase64(value: string): string {
  if (typeof Buffer !== "undefined") return Buffer.from(value, "utf-8").toString("base64");
  // Browser fallback: encode UTF-8 safely before btoa.
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  // eslint-disable-next-line no-undef
  return btoa(binary);
}

/**
 * Signs and submits the on-chain USDC payments that authorize x402 requests,
 * and serializes them into the `x-x402-payment` header value.
 */
export class X402Signer {
  private readonly keypair: Keypair;
  private readonly connection: Connection;
  private readonly payTo: string;
  private readonly asset: string;
  private readonly amount: string;
  private readonly decimals: number;
  private readonly commitment: Commitment;
  private readonly onPayment?: (receipt: X402PaymentReceipt) => void;

  constructor(options: X402SignerOptions) {
    if (!options?.keypair) throw new TtcConfigError("x402 signer requires a `keypair`.");
    if (!options.connection && !options.rpcUrl) {
      throw new TtcConfigError("x402 signer requires a `rpcUrl` (or a pre-built `connection`).");
    }
    this.keypair = resolveKeypair(options.keypair);
    this.commitment = options.commitment ?? "confirmed";
    this.connection = options.connection ?? new Connection(options.rpcUrl!, this.commitment);
    this.payTo = options.payTo ?? X402.payTo;
    this.asset = options.asset ?? X402.asset;
    this.amount = options.amount ?? X402.amount;
    this.decimals = options.decimals ?? X402.decimals;
    this.onPayment = options.onPayment;
  }

  /** Public key of the funding wallet (base58). */
  get payer(): string {
    return this.keypair.publicKey.toBase58();
  }

  /**
   * Send one $0.05 USDC payment to the treasury and return its receipt.
   * @throws {TtcPaymentError} if the transfer cannot be built, sent, or confirmed.
   */
  async pay(): Promise<X402PaymentReceipt> {
    const payer = this.keypair.publicKey;
    const mint = new PublicKey(this.asset);
    const treasury = new PublicKey(this.payTo);
    const amount = BigInt(this.amount);

    let fromAta: PublicKey;
    let toAta: PublicKey;
    try {
      fromAta = await getAssociatedTokenAddress(mint, payer);
      toAta = await getAssociatedTokenAddress(mint, treasury);
    } catch (cause) {
      throw new TtcPaymentError(`Failed to derive USDC token accounts: ${(cause as Error).message}`, { cause });
    }

    const transaction = new Transaction().add(
      createTransferCheckedInstruction(fromAta, mint, toAta, payer, amount, this.decimals),
    );

    let signature: string;
    try {
      // Set blockhash + fee payer explicitly so this works across web3.js versions.
      const { blockhash } = await this.connection.getLatestBlockhash(this.commitment);
      transaction.recentBlockhash = blockhash;
      transaction.feePayer = payer;
      signature = await sendAndConfirmTransaction(this.connection, transaction, [this.keypair], {
        commitment: this.commitment,
      });
    } catch (cause) {
      throw new TtcPaymentError(`x402 USDC payment failed: ${(cause as Error).message}`, { cause });
    }

    const receipt: X402PaymentReceipt = {
      signature,
      payer: payer.toBase58(),
      amount: this.amount,
      timestamp: Date.now(),
    };
    this.onPayment?.(receipt);
    return receipt;
  }

  /**
   * Make a payment and return the `x-x402-payment` header value for it.
   * The returned token is single-use — the server rejects replays.
   */
  async createHeader(): Promise<string> {
    const receipt = await this.pay();
    return `x402:${toBase64(JSON.stringify(receipt))}`;
  }
}
