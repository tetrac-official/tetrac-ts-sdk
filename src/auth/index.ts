/**
 * Authentication strategies.
 *
 * An {@link Authenticator} mutates the outgoing header set just before a
 * request is sent. Session auth simply attaches the token + public key;
 * x402 auth makes a fresh on-chain payment and attaches the payment header.
 */

import { HEADERS } from "../config.js";
import { X402Signer } from "./x402.js";

export { X402Signer } from "./x402.js";
export type { X402SignerOptions, X402PaymentReceipt, KeypairLike } from "./x402.js";

/** Context handed to an authenticator for a single request. */
export interface AuthContext {
  /** API path being requested, e.g. `/api/v1/markets/news`. */
  endpoint: string;
  /** HTTP method. */
  method: string;
  /** Mutable header map the authenticator writes into. */
  headers: Record<string, string>;
}

/** A pluggable per-request authentication strategy. */
export interface Authenticator {
  apply(ctx: AuthContext): void | Promise<void>;
}

/** Registered-user auth: `ttc-auth-token` + `ttc-public-key`. */
export class SessionAuthenticator implements Authenticator {
  constructor(
    private readonly authToken: string,
    private readonly publicKey: string,
  ) {}

  apply(ctx: AuthContext): void {
    ctx.headers[HEADERS.authToken] = this.authToken;
    ctx.headers[HEADERS.publicKey] = this.publicKey;
  }
}

/** x402 auth: pay $0.05 USDC on Solana per request and attach the proof header. */
export class X402Authenticator implements Authenticator {
  constructor(private readonly signer: X402Signer) {}

  async apply(ctx: AuthContext): Promise<void> {
    ctx.headers[HEADERS.payment] = await this.signer.createHeader();
  }

  /** Expose the underlying signer (e.g. to read the payer address). */
  get x402(): X402Signer {
    return this.signer;
  }
}

/** No-op auth — the server will respond 401/402. Used when nothing is configured. */
export class NoAuthenticator implements Authenticator {
  apply(): void {
    /* nothing to add */
  }
}
