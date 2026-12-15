# Microsoft 365 email setup (Microsoft Graph)

The website sends its email through the Microsoft 365 Business Basic mailbox
`contact@octazentechnologies.com` using the **Microsoft Graph API** with the
**OAuth 2.0 client-credentials flow**. No mailbox password is used or stored.

## 1. Existing email architecture (before this change)

- Stack: Next.js 15 (App Router, React 19), deployed to Cloudflare Workers through OpenNext.
- One email use only: the contact form.
  - `src/sections/contact.tsx` posts JSON to `POST /api/contact`.
  - `src/app/api/contact/route.ts` validated the input and sent a plain-text mail with `nodemailer`
    over SMTP to the GoDaddy server (`smtpout.secureserver.net`) with a username and password.
- Responses: `200 {ok:true}`, `400` (invalid input), `503` (email off / not configured), `502` (send failed).

## 2. What changed

| File | Change |
| --- | --- |
| `src/lib/mail.ts` | **New.** Graph mail client: token request, in-memory token cache, one retry on `401`, 10 s timeouts, recipient validation (to/cc/bcc/reply-to), safe logging. |
| `src/app/api/contact/route.ts` | Uses `sendMail()`. Sends an HTML email (all user input HTML-escaped). Same request/response contract as before. |
| `env.example` | Replaced the SMTP variables with the Microsoft ones. |
| `next.config.ts` | Removed `serverExternalPackages: ["nodemailer"]`. |
| `package.json`, `yarn.lock` | Removed `nodemailer` and `@types/nodemailer` (nothing else used them). |

`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER` and `EMAIL_PASS` (GoDaddy SMTP) are no longer used and can be deleted from every environment.

Environment variables are validated on first use (not at build time, so builds never need secrets).
A missing variable returns `503` to the visitor and logs the variable **names** (never values) on the server.

## 3. Microsoft configuration (you must do this)

### 3.1 Register the application (Entra admin center)

1. Sign in at <https://entra.microsoft.com> as a Global Administrator.
2. **Identity > Applications > App registrations > New registration**.
   - Name: `Octazen Website Mailer`
   - Supported account types: **Accounts in this organizational directory only (Single tenant)**
   - Redirect URI: leave empty.
3. On the **Overview** page copy:
   - **Application (client) ID** -> `MICROSOFT_CLIENT_ID`
   - **Directory (tenant) ID** -> `MICROSOFT_TENANT_ID`

### 3.2 Create a client secret

1. **Certificates & secrets > Client secrets > New client secret**.
2. Description `website`, expiry 12 or 24 months.
3. Copy the **Value** immediately (it is shown once) -> `MICROSOFT_CLIENT_SECRET`.
   Do not copy the "Secret ID".
4. Put a calendar reminder before it expires. When it expires, mail stops with `invalid_client`.

### 3.3 Add the API permission and grant admin consent

1. **API permissions > Add a permission > Microsoft Graph > Application permissions**.
2. Select **Mail.Send** (Application, not Delegated) and click **Add permissions**.
3. Click **Grant admin consent for <your organisation>** and confirm. The status must show a green tick.

> A Business Basic licence alone does not allow apps to send mail. This app registration, the
> permission and the admin consent are all required.

### 3.4 Restrict the app to the one mailbox (important)

`Mail.Send` as an *application* permission lets the app send as **any** mailbox in the tenant until it is restricted.
Restrict it with an Exchange Online **Application Access Policy**:

1. Create a mail-enabled security group containing only the allowed mailbox
   (Microsoft 365 admin center > Teams & groups > Active teams & groups > Security groups > Add a group,
   type *Mail-enabled security*, name `Website Mailer Allowed`, add `contact@octazentechnologies.com` as member).
2. In PowerShell (Windows PowerShell or PowerShell 7):

```powershell
Install-Module ExchangeOnlineManagement   # first time only
Connect-ExchangeOnline

New-ApplicationAccessPolicy `
  -AppId "<MICROSOFT_CLIENT_ID>" `
  -PolicyScopeGroupId "websitemailer-allowed@octazentechnologies.com" `
  -AccessRight RestrictAccess `
  -Description "Restrict Octazen website mailer to contact@ only"

# Verify (wait up to ~30 minutes for the policy to take effect)
Test-ApplicationAccessPolicy -Identity contact@octazentechnologies.com -AppId "<MICROSOFT_CLIENT_ID>"   # AccessCheckResult: Granted
Test-ApplicationAccessPolicy -Identity someoneelse@octazentechnologies.com -AppId "<MICROSOFT_CLIENT_ID>" # AccessCheckResult: Denied
```

Microsoft is moving this to *RBAC for Applications in Exchange Online*. If `New-ApplicationAccessPolicy`
is unavailable for your tenant, use RBAC for Applications with a management scope limited to the same mailbox
(see "Role Based Access Control for Applications in Exchange Online" in Microsoft Learn).

### 3.5 Mailbox requirements

- `contact@octazentechnologies.com` must be a licensed Exchange Online mailbox (a Business Basic user).
- A **shared mailbox** also works for Graph and does not need a licence, if you prefer that.

## 4. Environment variables

```env
MICROSOFT_TENANT_ID=<Directory (tenant) ID>
MICROSOFT_CLIENT_ID=<Application (client) ID>
MICROSOFT_CLIENT_SECRET=<client secret value>

EMAIL_FROM=contact@octazentechnologies.com   # the mailbox mail is sent AS
CONTACT_TO=contact@octazentechnologies.com   # where enquiries go; comma separated for several
EMAIL_SKIP=false                             # "true" disables sending (form returns 503)
```

### Local development

1. Copy `env.example` to `.env.local` (git-ignored) and fill in the values.
2. `yarn dev`, open <http://localhost:3000>, submit the contact form.
3. Never commit `.env*` files.

### Production (Cloudflare Workers)

Do **not** put the secret in `wrangler.jsonc` or in git.

- Dashboard: Workers & Pages > your project > **Settings > Variables and Secrets**.
  Add `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID` as *Text* and `MICROSOFT_CLIENT_SECRET` as **Secret**.
  Add `EMAIL_FROM`, `CONTACT_TO` and `EMAIL_SKIP`.
- Also add them under the **Build > Variables and secrets** section only if the build needs them (it does not).
- CLI alternative: `npx wrangler secret put MICROSOFT_CLIENT_SECRET`.
- Redeploy after changing values.

## 5. Testing

1. **Delivery:** submit the form; the mail arrives in `CONTACT_TO` from `contact@octazentechnologies.com`,
   and a copy is in the mailbox's Sent Items. "Reply" goes to the visitor (Reply-To).
2. **HTML:** check the table layout; try `<b>x</b>` in the message, it must show literally (escaped).
3. **Invalid recipient:** set `CONTACT_TO=not-an-email`; the form must return the "could not be sent" error (HTTP 502).
4. **Missing variables:** remove one Microsoft variable; HTTP 503 and the log lists the missing name.
5. **Wrong secret:** the log shows `Microsoft authentication failed (401): invalid_client`; the visitor gets HTTP 502.
6. **Permission problems:** `Graph sendMail failed (403): ErrorAccessDenied` (see troubleshooting).
7. **Token expiry:** tokens are cached in memory and refreshed 5 minutes before expiry; a `401` from Graph triggers one fresh token and a retry.

Quick manual test with curl:

```bash
curl -i -X POST http://localhost:3000/api/contact \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"you@example.com","subject":"Hello","message":"Test message"}'
```

## 6. Troubleshooting

| Log / symptom | Cause and fix |
| --- | --- |
| `Missing environment variables: ...` | The variable is not set in this environment (or the Worker was not redeployed). |
| `invalid_client` / `AADSTS7000215` | Wrong secret. You copied the Secret ID instead of the **Value**, or the secret expired. Create a new one. |
| `AADSTS700016` | Wrong `MICROSOFT_CLIENT_ID` or the app is in another tenant. |
| `AADSTS90002` | Wrong `MICROSOFT_TENANT_ID`. |
| `403 ErrorAccessDenied` / `Access is denied` | Admin consent is missing, `Mail.Send` was added as *Delegated*, or the Application Access Policy does not include this mailbox. Wait up to 30 minutes after changing a policy. |
| `404 ErrorInvalidUser` / `MailboxNotEnabledForRESTAPI` | `EMAIL_FROM` is not a valid Exchange Online mailbox (no licence, or typo). |
| `400 ErrorInvalidRecipients` | A recipient address is invalid. |
| `429` | Throttled; retry later. Business Basic has sending limits (about 10,000 recipients/day, 30 messages/minute). |
| Mail goes to Junk | Make sure SPF/DKIM/DMARC for `octazentechnologies.com` are set for Microsoft 365 (Admin center > Settings > Domains). |

## 7. Security recommendations

- Keep the secret only in Cloudflare Secrets / `.env.local`; rotate it before it expires and immediately if exposed.
- Keep the Application Access Policy so a leaked secret can only send as `contact@`.
- Use a dedicated mailbox for the website; do not use an administrator mailbox.
- The code logs only error codes, status and request IDs; never tokens, secrets or message bodies.
- Consider adding bot protection (Cloudflare Turnstile) or rate limiting to `/api/contact` to prevent form spam.
- Consider using a certificate instead of a secret for the app registration if you later move to a Node-only host.
