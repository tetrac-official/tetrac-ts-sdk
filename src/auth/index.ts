/**
 * Authentication strategies.
 *
 * An {@link Authenticator} mutates the outgoing header set just before a
 * request is sent. Session auth simply attaches the token + public key;
 * x402 auth makes a fresh on-chain payment and attaches the payment header.
 */

import { HEADERS } from "../config.js";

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

/**
 * Anything that can mint a single-use `x-x402-payment` header value.
 *
 * Declared structurally, and deliberately not as a dependency on `X402Signer`:
 * the real signer lives in `@tetrac/sdk/x402` because it needs
 * `@solana/web3.js` (58 KB gzip, 60 transitive packages). Naming the concrete
 * class here would pull all of that into the core entry for every consumer,
 * including the majority who authenticate with a session token and never make a
 * payment. This interface is the seam that keeps the core Solana-free.
 *
 * Implement it yourself to pay through a different rail, a custodial service, or
 * a stub in tests.
 */
export interface PaymentSigner {
  /** Pay, then return the header value. Single-use — the server rejects replays. */
  createHeader(): Promise<string>;
}

/** x402 auth: pay per request and attach the proof header. */
export class X402Authenticator implements Authenticator {
  constructor(private readonly signer: PaymentSigner) {}

  async apply(ctx: AuthContext): Promise<void> {
    ctx.headers[HEADERS.payment] = await this.signer.createHeader();
  }

  /** Expose the underlying signer (e.g. to read the payer address). */
  get x402(): PaymentSigner {
    return this.signer;
  }
}

/** No-op auth — the server will respond 401/402. Used when nothing is configured. */
export class NoAuthenticator implements Authenticator {
  apply(): void {
    /* nothing to add */
  }
}
