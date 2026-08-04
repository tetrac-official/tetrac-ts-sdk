/**
 * A browser app where the exchange keys belong to the **end user**.
 *
 * The keys go from the user's device straight to the Tetrac API — no integrator
 * server ever sees them. At rest they are AES-GCM ciphertext in `localStorage`,
 * encrypted under a non-extractable `CryptoKey` in IndexedDB.
 *
 * This is `local-agent.ts` with one line changed. The trading calls below are
 * identical; only the `credentials:` provider differs. That symmetry is the
 * point of the abstraction.
 *
 * Runs in a browser — bundle it with anything (Vite, Next.js, esbuild). No
 * aliases, no polyfills, no `node:` shims required.
 */
import { TtcClient } from "@tetrac/sdk";
import { EncryptedVault } from "@tetrac/sdk/browser";

const VENUE = "hyperliquid";

// Construct lazily. The constructor throws when IndexedDB / Web Crypto are
// absent, so a module-scope `new EncryptedVault()` would blow up during SSR in
// a framework that evaluates this file on the server (Next.js, Remix, Astro).
let cached: EncryptedVault | undefined;
const vault = () => (cached ??= new EncryptedVault());

/** Call this from your "save keys" form, after the user has entered them. */
export async function saveKeys(apiKey: string, apiSecret: string, passphrase?: string) {
  // Validate before persisting: a rejected key should never reach the vault and
  // then show up as a connected venue. `getBalance` is the cheapest call that
  // proves the venue accepts the credentials — read-only and needs no symbol.
  // Passed inline because they are not saved yet; inline always beats the provider.
  const probe = new TtcClient({ authToken: token(), publicKey: pubkey() });
  await probe.exchanges.getBalance(VENUE, { apiKey, apiSecret, ...(passphrase ? { passphrase } : {}) });

  await vault().put({
    exchange: VENUE,
    credentials: { apiKey, apiSecret, ...(passphrase ? { passphrase } : {}) },
    savedAt: Date.now(),
    lastCheck: { ok: true, at: Date.now() },
  });
}

/** The trading client. Identical to the agent's, except for the provider. */
function client() {
  return new TtcClient({
    authToken: token(),
    publicKey: pubkey(),
    credentials: vault(), // ← the only difference from local-agent.ts
  });
}

export async function renderAccount() {
  const ttc = client();

  // The vault decrypts on demand, per call, and holds no plaintext between them.
  const balances = await ttc.exchanges.getBalance(VENUE);
  const positions = await ttc.exchanges.getPositions(VENUE);
  const book = await ttc.exchanges.getBestBidAsk(VENUE, "BTC");

  return {
    // `symbol` is "" rather than a placeholder when a venue omits it — render
    // your own dash. The SDK never puts display text into data, and never
    // returns the literal string "[object Object]".
    positions: positions.map((p) => ({ ...p, symbol: p.symbol || "—" })),
    balances: balances.filter((b) => Number(b.balance) > 0),
    mid: book.mid,
  };
}

/** Forget one venue's keys — wire this to a "disconnect" button. */
export async function disconnect() {
  await vault().remove(VENUE);
}

// ── Session, from @tetrac/login-sdk ──
// Registration and login are not in this SDK; it consumes the session they mint.
declare function token(): string;
declare function pubkey(): string;

/**
 * ⚠️ What this protects against, and what it does not.
 *
 * Protects: anything that can read storage but not run script on your origin —
 * a stolen profile directory, a backup, an extension reading `localStorage`, a
 * pasted devtools dump. Those get ciphertext and a key handle `exportKey`
 * refuses to unwrap.
 *
 * Does NOT protect: script execution on your origin. XSS can call `vault().get()`
 * exactly as this file does. No browser primitive fixes that. Put the real
 * mitigations in your key-entry UI: trade-only API keys with withdrawals
 * disabled, an IP allowlist where the venue supports one, and `MemoryCredentials`
 * instead of this vault for high-value accounts.
 */
