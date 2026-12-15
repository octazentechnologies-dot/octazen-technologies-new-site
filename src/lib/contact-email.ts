import { escapeHtml } from "@/lib/mail";

type Enquiry = {
  name: string;
  email: string;
  phone?: string;
  company?: string;
  service?: string;
  subject: string;
  message: string;
};

function detailRow(label: string, valueHtml: string, last = false) {
  const border = last ? "" : "border-bottom:1px solid #e8eef8;";
  return `<tr>
    <td style="padding:14px 20px;width:120px;vertical-align:top;${border}">
      <p style="margin:0;font-size:12px;line-height:1.4;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7c99;font-family:Segoe UI,Arial,sans-serif;">${escapeHtml(label)}</p>
    </td>
    <td style="padding:14px 20px;vertical-align:top;${border}">
      <p style="margin:0;font-size:15px;line-height:1.5;color:#102a56;font-family:Segoe UI,Arial,sans-serif;">${valueHtml}</p>
    </td>
  </tr>`;
}

/** Polished HTML body for website contact enquiries (Outlook-safe inline styles). */
export function buildContactEnquiryHtml(enquiry: Enquiry) {
  const phone = enquiry.phone?.trim();
  const company = enquiry.company?.trim();
  const service = enquiry.service?.trim();
  const messageHtml = escapeHtml(enquiry.message).replace(/\r?\n/g, "<br>");

  const rows = [
    detailRow("Name", escapeHtml(enquiry.name)),
    detailRow(
      "Email",
      `<a href="mailto:${escapeHtml(enquiry.email)}" style="color:#0a3494;text-decoration:none;font-weight:600;">${escapeHtml(enquiry.email)}</a>`,
    ),
    phone
      ? detailRow(
          "Phone",
          `<a href="tel:${escapeHtml(phone)}" style="color:#0a3494;text-decoration:none;">${escapeHtml(phone)}</a>`,
        )
      : "",
    company ? detailRow("Company", escapeHtml(company)) : "",
    service ? detailRow("Service", escapeHtml(service), true) : detailRow("Service", "—", true),
  ]
    .filter(Boolean)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>Website enquiry</title>
</head>
<body style="margin:0;padding:0;background-color:#eef3fb;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#eef3fb;">
    <tr>
      <td align="center" style="padding:28px 16px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d9e4f5;">

          <tr>
            <td style="background-color:#0a3494;padding:22px 28px;">
              <p style="margin:0;font-family:Segoe UI,Arial,sans-serif;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#9ec0ff;">Octazen Technologies</p>
              <h1 style="margin:8px 0 0;font-family:Segoe UI,Arial,sans-serif;font-size:24px;line-height:1.25;font-weight:700;color:#ffffff;">New website enquiry</h1>
            </td>
          </tr>

          <tr>
            <td style="padding:22px 28px 8px;background-color:#ffffff;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f4f8ff;border:1px solid #d7e5fb;border-radius:12px;">
                <tr>
                  <td style="padding:14px 16px;">
                    <p style="margin:0 0 4px;font-family:Segoe UI,Arial,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7c99;">Subject</p>
                    <p style="margin:0;font-family:Segoe UI,Arial,sans-serif;font-size:16px;line-height:1.4;font-weight:600;color:#0a3494;">${escapeHtml(enquiry.subject)}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:12px 28px 8px;background-color:#ffffff;">
              <p style="margin:0 0 10px;font-family:Segoe UI,Arial,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7c99;">Contact details</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid #e8eef8;border-radius:12px;overflow:hidden;background-color:#ffffff;">
                ${rows}
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:12px 28px 8px;background-color:#ffffff;">
              <p style="margin:0 0 10px;font-family:Segoe UI,Arial,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7c99;">Message</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f8fafc;border:1px solid #e8eef8;border-radius:12px;">
                <tr>
                  <td style="padding:16px 18px;font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.65;color:#1f2937;">
                    ${messageHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:22px 28px 8px;background-color:#ffffff;">
              <a href="mailto:${escapeHtml(enquiry.email)}?subject=${encodeURIComponent(`Re: ${enquiry.subject}`)}"
                 style="display:inline-block;background-color:#0a3494;color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:14px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;">
                Reply to ${escapeHtml(enquiry.name)}
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:18px 28px 26px;background-color:#ffffff;">
              <p style="margin:0;font-family:Segoe UI,Arial,sans-serif;font-size:12px;line-height:1.5;color:#8a97ad;text-align:center;">
                Sent from the Octazen Technologies website contact form.<br>
                You can also reply directly to this email.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
