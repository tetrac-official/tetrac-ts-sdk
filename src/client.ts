/**
 * {@link TtcClient} — the entry point to the TetracTrading API.
 *
 * @example Session auth (registered Tetracusers)
 * ```ts
 * const ttc = new TtcClient({ authToken: "…", publicKey: "…" });
 * const news = await ttc.intelligence.news();
 * ```
 *
 * @example x402 micropayment auth (pay-per-call, $0.05 USDC on Solana)
 * ```ts
 * import { X402Signer } from "@tetrac/sdk/x402"; // separate subpath — see below
 *
 * const ttc = new TtcClient({
 *   x402: new X402Signer({ keypair: process.env.SOLANA_SECRET_KEY!, rpcUrl: process.env.SOLANA_RPC! }),
 * });
 * const oi = await ttc.markets.openInterest(); // sends a payment, then the request
 * ```
 */

import {
  type Authenticator,
  NoAuthenticator,
  type PaymentSigner,
  SessionAuthenticator,
  X402Authenticator,
} from "./auth/index.js";
import { resolveBaseUrl } from "./config.js";
import type { CredentialProvider } from "./credentials/index.js";
import { TtcConfigError } from "./errors.js";
import { type FetchLike, HttpClient } from "./http.js";
import { ExchangesResource } from "./resources/exchanges.js";
import { IntelligenceResource } from "./resources/intelligence.js";
import { MarketsResource } from "./resources/markets.js";
import { ScannerResource } from "./resources/scanner.js";

/** Options for constructing a {@link TtcClient}. */
export interface TtcClientOptions {
  /**
   * API origin. When omitted, falls back to the `TTC_BASE_URL` environment
   * variable (e.g. `http://localhost:3000` for local dev), then to the
   * production default `https://tetrac.xyz`.
   */
  baseUrl?: string;

  // ── Session auth (use both together) ──
  /** Tetracsession token (`ttc-auth-token`). Requires `publicKey` too. */
  authToken?: string;
  /** Solana public key tied to the session (`ttc-public-key`). */
  publicKey?: string;

  // ── x402 auth (used when no session is configured) ──
  /**
   * A pre-built payment signer for pay-per-call auth.
   *
   * Takes an instance rather than options because constructing one requires
   * `@solana/web3.js`, and the core entry must not import it — see
   * {@link PaymentSigner}. Build it from the `@tetrac/sdk/x402` subpath:
   *
   * ```ts
   * import { X402Signer } from "@tetrac/sdk/x402";
   * new TtcClient({ x402: new X402Signer({ keypair, rpcUrl }) });
   * ```
   */
  x402?: PaymentSigner;

  /**
   * Where exchange API credentials come from, when they are not passed inline
   * on the call.
   *
   * This is the one line that differs between a local agent and a browser app:
   *
   * ```ts
   * import { EnvCredentials }   from "@tetrac/sdk/node";     // agent: .env
   * import { EncryptedVault }   from "@tetrac/sdk/browser";  // browser: at rest, on device
   * import { MemoryCredentials } from "@tetrac/sdk/credentials"; // either: session only
   * ```
   *
   * Optional. Without it, `exchanges` calls must carry credentials inline.
   */
  credentials?: CredentialProvider;

  /** Custom fetch implementation. Defaults to the global `fetch` (Node 18+). */
  fetch?: FetchLike;
  /** Per-request timeout in ms. Defaults to 30000. */
  timeout?: number;
  /** Override the default `User-Agent`. */
  userAgent?: string;
  /** Extra headers sent with every request. */
  defaultHeaders?: Record<string, string>;
  /** Receives the `x-x402-receipt` header value after each response. */
  onReceipt?: (receipt: string | null) => void;
}

/** Decide which authentication strategy the options describe. */
function resolveAuthenticator(options: TtcClientOptions): Authenticator {
  const hasToken = Boolean(options.authToken);
  const hasKey = Boolean(options.publicKey);

  // Session auth takes priority and needs both halves.
  if (hasToken || hasKey) {
    if (!hasToken || !hasKey) {
      throw new TtcConfigError("Session auth requires BOTH `authToken` and `publicKey`.");
    }
    return new SessionAuthenticator(options.authToken!, options.publicKey!);
  }

  if (options.x402) return new X402Authenticator(options.x402);

  // Nothing configured — requests will 401/402. Allowed so callers can supply
  // a pre-signed header through `defaultHeaders` if they really want to.
  return new NoAuthenticator();
}

export class TtcClient {
  /** Real-time tickers, funding, open interest, listings, volume. */
  readonly markets: MarketsResource;
  /** Tetracmulti-timeframe technical scanner. */
  readonly scanner: ScannerResource;
  /** News, AI insights, economic calendar, market quakes. */
  readonly intelligence: IntelligenceResource;
  /** Unified read + trade across 34 exchanges. */
  readonly exchanges: ExchangesResource;

  private readonly http: HttpClient;
  private readonly authenticator: Authenticator;

  constructor(options: TtcClientOptions = {}) {
    const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchImpl) {
      throw new TtcConfigError(
        "No fetch implementation found. Provide `options.fetch` or run on Node 18+.",
      );
    }

    this.authenticator = resolveAuthenticator(options);
    this.http = new HttpClient({
      baseUrl: options.baseUrl ?? resolveBaseUrl(),
      fetch: fetchImpl,
      authenticator: this.authenticator,
      timeout: options.timeout ?? 30_000,
      userAgent: options.userAgent,
      defaultHeaders: options.defaultHeaders,
      onReceipt: options.onReceipt,
    });

    this.markets = new MarketsResource(this.http);
    this.scanner = new ScannerResource(this.http);
    this.intelligence = new IntelligenceResource(this.http);
    this.exchanges = new ExchangesResource(this.http, options.credentials);
  }

  /**
   * The x402 signer, when x402 auth is configured. Useful for reading the
   * payer address or wiring an `onPayment` log. Returns `undefined` for
   * session / no auth.
   */
  get x402(): PaymentSigner | undefined {
    return this.authenticator instanceof X402Authenticator ? this.authenticator.x402 : undefined;
  }
}
