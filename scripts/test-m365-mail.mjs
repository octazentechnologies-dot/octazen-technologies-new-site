/**
 * Local Microsoft 365 mail smoke test.
 *
 * Usage:
 *   1. Create .env.local with MICROSOFT_* and EMAIL_FROM / CONTACT_TO
 *   2. node scripts/test-m365-mail.mjs
 *
 * Never commits secrets. Prints only error codes / status, not tokens.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvLocal() {
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) {
    console.error("Missing .env.local in the project root.");
    process.exit(1);
  }
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i < 0) continue;
    const key = trimmed.slice(0, i).trim();
    let value = trimmed.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvLocal();

const tenantId = process.env.MICROSOFT_TENANT_ID?.trim();
const clientId = process.env.MICROSOFT_CLIENT_ID?.trim();
const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim();
const from = process.env.EMAIL_FROM?.trim();
const to = (process.env.CONTACT_TO || from)?.trim();

const missing = [
  ["MICROSOFT_TENANT_ID", tenantId],
  ["MICROSOFT_CLIENT_ID", clientId],
  ["MICROSOFT_CLIENT_SECRET", clientSecret],
  ["EMAIL_FROM", from],
].filter(([, v]) => !v);

if (missing.length) {
  console.error("Missing:", missing.map(([k]) => k).join(", "));
  process.exit(1);
}

console.log("1) Requesting access token…");
const tokenRes = await fetch(
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
  {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  },
);
const tokenBody = await tokenRes.json().catch(() => ({}));
if (!tokenRes.ok || !tokenBody.access_token) {
  console.error("TOKEN FAILED", tokenRes.status);
  console.error("error:", tokenBody.error);
  console.error("description:", String(tokenBody.error_description || "").split("\n")[0]);
  console.error("\nFix:");
  console.error("- invalid_client / AADSTS7000215 → secret Value is wrong (not Secret ID). Create a new secret.");
  console.error("- AADSTS700016 → wrong MICROSOFT_CLIENT_ID");
  console.error("- AADSTS90002 → wrong MICROSOFT_TENANT_ID");
  process.exit(1);
}
console.log("   Token OK");

console.log("2) Calling Graph sendMail as", from, "→", to);
const sendRes = await fetch(
  `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokenBody.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        subject: "Octazen website mail test",
        body: {
          contentType: "HTML",
          content: "<p>Test from <code>scripts/test-m365-mail.mjs</code>.</p>",
        },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: true,
    }),
  },
);

if (sendRes.status === 202) {
  console.log("   SEND OK (202). Check inbox:", to);
  process.exit(0);
}

const sendBody = await sendRes.json().catch(() => ({}));
console.error("SEND FAILED", sendRes.status);
console.error("code:", sendBody.error?.code);
console.error("message:", sendBody.error?.message);
console.error("request-id:", sendRes.headers.get("request-id"));
console.error("\nFix:");
console.error("- 403 ErrorAccessDenied → Grant admin consent for Mail.Send, wait for Application Access Policy");
console.error("- 404 ErrorInvalidUser → EMAIL_FROM is not a licensed mailbox");
process.exit(1);
