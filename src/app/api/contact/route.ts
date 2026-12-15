import { NextResponse } from "next/server";
import { buildContactEnquiryHtml } from "@/lib/contact-email";
import { MailError, contactRecipients, sendMail } from "@/lib/mail";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function field(value: unknown, max: number) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function messageField(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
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

  const html = buildContactEnquiryHtml({
    name,
    email,
    phone,
    company,
    service,
    subject,
    message,
  });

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
