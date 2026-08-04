/**
 * Authentication — register a new Tetracaccount or log in to an existing one.
 *
 * These hit the public `/api/auth/*` endpoints (no session/x402 auth needed),
 * so they work on a client constructed with no credentials:
 *
 * ```ts
 * const ttc = new TtcClient();
 * const acct = await ttc.auth.register({ email: "me@example.com" });
 * // persist acct.passkey + acct.wallets somewhere safe, then:
 * const ttc2 = new TtcClient({ authToken: acct.authToken, publicKey: acct.publicKey });
 * ```
 *
 * NODE ONLY: `register` generates and encrypts wallets via `node:crypto`.
 */

import {
  cryptoEsEncrypt,
  deriveApiKey,
  generateEmail,
  generateEvmWallet,
  generateSolanaKeypair,
  hashPasskeyForServer,
  randomPasskey,
} from "../auth/account.js";
import { TtcApiError, TtcConfigError } from "../errors.js";
import type { HttpClient } from "../http.js";
import type { LoginParams, LoginResult, RegisterOptions, RegisterResult } from "../types.js";

interface RawAuthResponse {
  success?: boolean;
  authToken?: string;
  publicKey?: string;
  user?: Record<string, never>;
  message?: string;
  error?: string;
  code?: number;
}

export class AuthResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Register a new account. Generates four client-side wallets (solana, orderly,
   * evm, evmSigning), encrypts each private key with the derived apiKey, and
   * posts the blob + hashed passkey to `POST /api/auth/register`.
   *
   * The returned {@link RegisterResult} contains the **plaintext** passkey and
   * wallet secrets — persist them securely; they cannot be recovered later.
   */
  async register(options: RegisterOptions = {}): Promise<RegisterResult> {
    const email = options.email && options.email.length > 0 ? options.email : generateEmail();
    const passkey = options.passkey && options.passkey.length > 0 ? options.passkey : randomPasskey();

    const apiKey = deriveApiKey(passkey, email);
    const hashedPasskey = hashPasskeyForServer(passkey);

    const solana = generateSolanaKeypair();
    const orderly = generateSolanaKeypair();
    const evm = generateEvmWallet();
    const evmSigning = generateEvmWallet();

    const body = {
      email,
      pubKey: solana.publicKey,
      hashedPasskey,
      clientGeneratedWallets: {
        solana: { publicKey: solana.publicKey, encryptedPrivateKey: cryptoEsEncrypt(solana.secretKeyHex, apiKey) },
        orderly: { publicKey: orderly.publicKey, encryptedPrivateKey: cryptoEsEncrypt(orderly.secretKeyHex, apiKey) },
        evm: { address: evm.address, encryptedPrivateKey: cryptoEsEncrypt(evm.privateKey, apiKey) },
        evmSigning: { address: evmSigning.address, encryptedPrivateKey: cryptoEsEncrypt(evmSigning.privateKey, apiKey) },
      },
    };

    const raw = await this.http.request<RawAuthResponse>("POST", "/api/auth/register", { body, skipAuth: true });
    if (!raw?.success || !raw.authToken) {
      throw new TtcApiError(raw?.error ?? raw?.message ?? "Registration failed", 200, raw?.code, raw);
    }

    return {
      success: true,
      authToken: raw.authToken,
      email,
      passkey,
      publicKey: solana.publicKey,
      apiKey,
      wallets: { solana, orderly, evm, evmSigning },
      env: {
        TTC_EMAIL: email,
        TTC_PASSKEY: passkey,
        TTC_AUTH_TOKEN: raw.authToken,
        TTC_PUBLIC_KEY: solana.publicKey,
        TTC_TOKEN_ISSUED_AT: String(Math.floor(Date.now() / 1000)),
      },
      raw,
    };
  }

  /**
   * Log in with email + passkey. Returns a fresh 24h session token.
   * `POST /api/auth/login`
   */
  async login(params: LoginParams): Promise<LoginResult> {
    if (!params?.email || !params?.passkey) {
      throw new TtcConfigError("login requires both `email` and `passkey`.");
    }
    const raw = await this.http.request<RawAuthResponse>("POST", "/api/auth/login", {
      body: { email: params.email, passKey: params.passkey },
      skipAuth: true,
    });
    if (!raw?.success || !raw.authToken) {
      throw new TtcApiError(raw?.error ?? raw?.message ?? "Login failed", 200, raw?.code, raw);
    }
    return {
      success: true,
      authToken: raw.authToken,
      publicKey: raw.user?.["publicKey"] as string | undefined,
      user: raw.user,
      raw,
    };
  }
}
