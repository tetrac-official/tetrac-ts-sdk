/**
 * Register a new Tetracaccount (generates + encrypts wallets client-side), then
 * use the returned session token, and later log back in with email + passkey.
 *
 * NODE ONLY — register uses node:crypto to build the wallet blob.
 *
 * Run: npx tsx examples/register-login.ts
 */
import { writeFileSync } from "node:fs";
import { TtcClient } from "@tetrac/sdk";

async function main() {
  // No credentials needed to register/login — these are public endpoints.
  const ttc = new TtcClient();

  // 1) Register. Pass your own email/passkey, or omit to auto-generate.
  const acct = await ttc.auth.register({ email: process.env.TTC_EMAIL });

  console.log("Registered:", acct.email);
  console.log("Public key:", acct.publicKey);
  console.log("⚠️  Save this passkey — it cannot be recovered:", acct.passkey);

  // Persist the session vars (the SDK never writes files for you).
  writeFileSync(
    ".env.generated",
    Object.entries(acct.env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n",
  );
  // acct.wallets holds the plaintext keys (solana/orderly/evm/evmSigning) — store securely.

  // 2) Use the token immediately for session auth.
  const authed = new TtcClient({ authToken: acct.authToken, publicKey: acct.publicKey });
  const news = await authed.intelligence.news();
  console.log("Authed call ok — latest headline:", news.items[0]?.title);

  // 3) Later, from a fresh process, log back in with email + passkey.
  const { authToken } = await ttc.auth.login({ email: acct.email, passkey: acct.passkey });
  console.log("Re-login ok, fresh token length:", authToken.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
