/**
 * Recover a wallet secret from a stored blob, then trade with the account.
 *
 * Replaces the old `register-login.ts`: this SDK no longer registers or logs in
 * (see README → "Getting an account"). `@tetrac/login-sdk` mints the session;
 * these primitives decrypt the wallet blobs that account already holds.
 *
 * Both entries are isomorphic — this example is written for Node only because
 * it reads `process.env`, not because the crypto needs Node.
 *
 * Run: TTC_EMAIL=… TTC_PASSKEY=… TTC_TOKEN=… TTC_PUBKEY=… npx tsx examples/account-crypto.ts
 */
import { TtcClient } from "@tetrac/sdk";
import { cryptoEsDecrypt, deriveApiKey } from "@tetrac/sdk/crypto";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}. See the header comment.`);
  return value;
}

async function main() {
  // 1) The apiKey is derived, never stored: PBKDF2(passkey, email). It is the
  //    only thing that opens the wallet blobs, and the server never sees it.
  //    It is synchronous and takes a few hundred ms — in a UI, keep it off the
  //    interaction path.
  const apiKey = deriveApiKey(required("TTC_PASSKEY"), required("TTC_EMAIL"));

  // 2) Decrypt a blob you already hold. `encryptedPrivateKey` is the field name
  //    on each wallet in the account record ("U2FsdGVkX1…" — OpenSSL "Salted__").
  const blob = process.env.TTC_ENCRYPTED_SOLANA_KEY;
  if (blob) {
    const secretKeyHex = cryptoEsDecrypt(blob, apiKey);
    console.log("Recovered solana secret:", secretKeyHex.length, "hex chars (expect 128)");
    // ⚠️ Plaintext key material. Do not log it, and do not write it anywhere durable.
  } else {
    console.log("No TTC_ENCRYPTED_SOLANA_KEY set — skipping the decrypt step.");
  }

  // 3) Trading is unrelated to any of the above: it needs only the session that
  //    @tetrac/login-sdk minted.
  const ttc = new TtcClient({
    authToken: required("TTC_TOKEN"),
    publicKey: required("TTC_PUBKEY"),
  });
  const news = await ttc.intelligence.news();
  console.log("Authed call ok — latest headline:", news.items[0]?.title);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
