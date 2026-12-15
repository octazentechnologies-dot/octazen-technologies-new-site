/**
 * Microsoft 365 mail sender (Microsoft Graph, OAuth 2.0 client-credentials flow).
 *
 * Server-side only. Uses plain `fetch`, so it runs on Node.js and on
 * Cloudflare Workers (OpenNext) alike. No mailbox password is ever used.
 *
 * Required environment variables:
 *   MICROSOFT_TENANT_ID, MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, EMAIL_FROM
 * Optional:
 *   CONTACT_TO (comma separated), EMAIL_SKIP ("true" disables sending)
 */

const REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_SAFETY_MARGIN_MS = 5 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export type MailErrorCode =
  | "skipped"
  | "not_configured"
  | "invalid_recipient"
  | "auth_failed"
  | "send_failed";

export class MailError extends Error {
  constructor(
    public readonly code: MailErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MailError";
  }
}

export type MailMessage = {
  to: string | string[];
  subject: string;
  html: string;
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string | string[];
};

type MailConfig = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  from: string;
};

const REQUIRED_ENV = [
  "MICROSOFT_TENANT_ID",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "EMAIL_FROM",
] as const;

export function isMailSkipped() {
  return process.env.EMAIL_SKIP === "true";
}

/** Names (never values) of required variables that are not set. */
export function missingMailEnv() {
  return REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
}

function readConfig(): MailConfig {
  const missing = missingMailEnv();
  if (missing.length > 0) {
    console.error(`[mail] Missing environment variables: ${missing.join(", ")}`);
    throw new MailError("not_configured", "Email is not configured.");
  }
  return {
    tenantId: process.env.MICROSOFT_TENANT_ID!.trim(),
    clientId: process.env.MICROSOFT_CLIENT_ID!.trim(),
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET!.trim(),
    from: process.env.EMAIL_FROM!.trim(),
  };
}

/** Splits "a@x.com, b@y.com" (or an array) into a validated list. */
export function parseRecipients(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const list = (Array.isArray(value) ? value : value.split(/[,;]/))
    .map((item) => item.trim())
    .filter(Boolean);
  for (const address of list) {
    if (!EMAIL_PATTERN.test(address)) {
      throw new MailError("invalid_recipient", "Invalid recipient address.");
    }
  }
  return list;
}

/** Recipients for website enquiries (CONTACT_TO, falling back to EMAIL_FROM). */
export function contactRecipients() {
  return parseRecipients(process.env.CONTACT_TO?.trim() || process.env.EMAIL_FROM);
}

type CachedToken = { value: string; expiresAt: number };
let cachedToken: (CachedToken & { key: string }) | null = null;
let pendingToken: Promise<string> | null = null;

async function requestToken(config: MailConfig): Promise<string> {
  const response = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    },
  ).catch((error: unknown) => {
    console.error("[mail] Token request failed:", error instanceof Error ? error.name : "unknown");
    throw new MailError("auth_failed", "Could not reach Microsoft sign-in.");
  });

  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    // error_description may contain trace ids but never the secret; keep only the first line.
    console.error(
      `[mail] Microsoft authentication failed (${response.status}): ${data.error ?? "unknown"} - ${
        data.error_description?.split("\n")[0] ?? ""
      }`,
    );
    throw new MailError("auth_failed", "Microsoft authentication failed.");
  }

  cachedToken = {
    key: `${config.tenantId}:${config.clientId}`,
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

async function getToken(config: MailConfig, forceRefresh = false): Promise<string> {
  const key = `${config.tenantId}:${config.clientId}`;
  if (
    !forceRefresh &&
    cachedToken &&
    cachedToken.key === key &&
    cachedToken.expiresAt - TOKEN_SAFETY_MARGIN_MS > Date.now()
  ) {
    return cachedToken.value;
  }
  if (!pendingToken) {
    pendingToken = requestToken(config).finally(() => {
      pendingToken = null;
    });
  }
  return pendingToken;
}

function toRecipients(addresses: string[]) {
  return addresses.map((address) => ({ emailAddress: { address } }));
}

async function postMail(config: MailConfig, token: string, payload: unknown) {
  return fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(config.from)}/sendMail`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    },
  );
}

export async function sendMail(message: MailMessage): Promise<void> {
  if (isMailSkipped()) throw new MailError("skipped", "Email sending is turned off.");

  const config = readConfig();
  const to = parseRecipients(message.to);
  if (to.length === 0) throw new MailError("invalid_recipient", "No recipient given.");
  const cc = parseRecipients(message.cc);
  const bcc = parseRecipients(message.bcc);
  const replyTo = parseRecipients(message.replyTo);

  const payload = {
    message: {
      subject: message.subject,
      body: { contentType: "HTML", content: message.html },
      toRecipients: toRecipients(to),
      ...(cc.length ? { ccRecipients: toRecipients(cc) } : {}),
      ...(bcc.length ? { bccRecipients: toRecipients(bcc) } : {}),
      ...(replyTo.length ? { replyTo: toRecipients(replyTo) } : {}),
    },
    saveToSentItems: true,
  };

  let token = await getToken(config);
  let response: Response;
  try {
    response = await postMail(config, token, payload);
    if (response.status === 401) {
      // Token expired or was revoked: get a fresh one and retry once.
      token = await getToken(config, true);
      response = await postMail(config, token, payload);
    }
  } catch (error) {
    if (error instanceof MailError) throw error;
    console.error("[mail] Graph request failed:", error instanceof Error ? error.name : "unknown");
    throw new MailError("send_failed", "Could not reach Microsoft Graph.");
  }

  if (response.status === 202) return;

  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  console.error(
    `[mail] Graph sendMail failed (${response.status}): ${data.error?.code ?? "unknown"} - ${
      data.error?.message?.split("\n")[0] ?? ""
    } [request-id: ${response.headers.get("request-id") ?? "n/a"}]`,
  );
  throw new MailError(
    response.status === 401 || response.status === 403 ? "auth_failed" : "send_failed",
    "Microsoft Graph rejected the message.",
  );
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
