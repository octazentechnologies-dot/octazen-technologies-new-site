import { NextResponse } from "next/server";
import { MailError, contactRecipients, escapeHtml, sendMail } from "@/lib/mail";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function field(value: unknown, max: number) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function messageField(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

function row(label: string, value: string) {
  return `<tr>
    <td style="padding:8px 12px;font-weight:600;color:#0a3494;white-space:nowrap;vertical-align:top;border-bottom:1px solid #e5e9f2;">${escapeHtml(label)}</td>
    <td style="padding:8px 12px;color:#1f2937;border-bottom:1px solid #e5e9f2;">${value}</td>
  </tr>`;
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const name = field(body.name, 120);
  const email = field(body.email, 200);
  const phone = field(body.phone, 40);
  const company = field(body.company, 120);
  const service = field(body.service, 80);
  const subject = field(body.subject, 160);
  const message = messageField(body.message, 4000);

  if (!name || !email || !subject || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Please complete the required fields." }, { status: 400 });
  }

  const rows = [
    row("Name", escapeHtml(name)),
    row("Email", `<a href="mailto:${escapeHtml(email)}" style="color:#2563eb;">${escapeHtml(email)}</a>`),
    phone && row("Phone", escapeHtml(phone)),
    company && row("Company", escapeHtml(company)),
    service && row("Service", escapeHtml(service)),
    row("Message", escapeHtml(message).replace(/\r?\n/g, "<br>")),
  ]
    .filter(Boolean)
    .join("");

  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;">
    <h2 style="color:#0a3494;margin:0 0 16px;">New website enquiry</h2>
    <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border:1px solid #e5e9f2;border-radius:8px;border-collapse:separate;">${rows}</table>
    <p style="color:#6b7280;font-size:12px;margin-top:16px;">Sent from the Octazen Technologies website contact form. Reply to this email to answer the sender.</p>
  </div>`;

  try {
    await sendMail({
      to: contactRecipients(),
      replyTo: email,
      subject: `Website enquiry: ${subject}`,
      html,
    });
  } catch (error) {
    if (error instanceof MailError) {
      if (error.code === "skipped") {
        return NextResponse.json(
          { error: "Email is turned off right now. Please write to us directly.", code: error.code },
          { status: 503 },
        );
      }
      if (error.code === "not_configured") {
        return NextResponse.json(
          { error: "Email is not configured yet. Please write to us directly.", code: error.code },
          { status: 503 },
        );
      }
      return NextResponse.json(
        { error: "The message could not be sent. Please email us directly.", code: error.code },
        { status: 502 },
      );
    }
    console.error("[mail] Unexpected contact error:", error instanceof Error ? error.name : "unknown");
    return NextResponse.json(
      { error: "The message could not be sent. Please email us directly.", code: "send_failed" },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true });
}
