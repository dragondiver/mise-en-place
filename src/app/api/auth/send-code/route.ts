import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateCode, storeCode } from "@/lib/otp";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_PER_WINDOW = 3;

function otpEmail(code: string) {
  // Subject + body keep "Code: 123456" as a single text run for iOS QuickType autofill.
  // Avoid letter-spacing/font-variant on the digits — iOS NSDataDetector is most reliable
  // when the code sits directly next to the keyword "Code:".
  const subject = `Mise en Place Code: ${code}`;
  const text = `Dein Mise en Place Code: ${code}\n\nGib den Code in der App ein. Er ist 10 Minuten gültig.\n\nFalls du den Code nicht angefordert hast, kannst du diese Email ignorieren.`;
  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#fafaf9;padding:40px 20px">
    <tr><td align="center">
      <table width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;border:1px solid #e7e5e4;padding:40px" cellpadding="0" cellspacing="0">
        <tr><td align="center" style="padding-bottom:32px">
          <p style="margin:0;font-size:24px;font-weight:700;color:#1c1917">Mise en Place</p>
          <p style="margin:4px 0 0;font-size:14px;color:#a8a29e">Familienrezepte einfach verwalten</p>
        </td></tr>
        <tr><td align="center" style="padding-bottom:32px">
          <p style="margin:0;font-size:18px;color:#44403c;line-height:1.6">Dein Code: <strong style="font-size:32px;color:#d97706">${code}</strong></p>
        </td></tr>
        <tr><td align="center" style="padding-bottom:24px">
          <p style="margin:0;font-size:13px;color:#78716c;line-height:1.6">Gib diesen Code in der App ein. Gültig 10 Minuten.</p>
        </td></tr>
        <tr><td style="border-top:1px solid #f5f5f4;padding-top:24px">
          <p style="margin:0;font-size:12px;color:#a8a29e">Falls du den Code nicht angefordert hast, kannst du diese Email ignorieren.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  return { subject, html, text };
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const rawEmail = body?.email;
  if (typeof rawEmail !== "string" || !rawEmail.includes("@")) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }
  const email = rawEmail.trim().toLowerCase();

  const windowStart = new Date(Date.now() - WINDOW_MS);
  const recent = await prisma.rateLimitLog.count({
    where: { userId: email, action: "auth_send_code", createdAt: { gte: windowStart } },
  });
  if (recent >= MAX_PER_WINDOW) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  await prisma.rateLimitLog.create({ data: { userId: email, action: "auth_send_code" } });

  const code = generateCode();
  await storeCode(email, code);

  const { subject, html, text } = otpEmail(code);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Mise en Place <noreply@mise-en-place.app>",
      to: email,
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    console.error("[send-code] resend failed:", error);
    return NextResponse.json({ error: "Email send failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
