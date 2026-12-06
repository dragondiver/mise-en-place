import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendInvitationEmail({
  inviteeEmail,
  inviterName,
  familyName,
}: {
  inviteeEmail: string;
  inviterName: string;
  familyName: string;
}) {
  // APP_URL statt NEXTAUTH_URL: NEXTAUTH_URL zwingt next-auth auf eine einzige
  // Adresse, die App laeuft aber unter zwei (siehe docs/eigene-domain.md).
  const appUrl = process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? "https://mise-en-place.fhuber.com";
  const settingsUrl = `${appUrl}/de/settings`;
  const safeInviterName = escapeHtml(inviterName);
  const safeFamilyName = escapeHtml(familyName);

  const html = `<!DOCTYPE html>
<html lang="de">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#fafaf9;padding:40px 20px">
    <tr><td align="center">
      <table width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;border:1px solid #e7e5e4;padding:40px" cellpadding="0" cellspacing="0">
        <tr><td align="center" style="padding-bottom:32px">
          <p style="margin:0;font-size:24px;font-weight:700;color:#1c1917">Mise en Place</p>
          <p style="margin:4px 0 0;font-size:14px;color:#a8a29e">Familienrezepte einfach verwalten</p>
        </td></tr>
        <tr><td style="padding-bottom:24px">
          <p style="margin:0;font-size:15px;color:#44403c;line-height:1.6"><strong>${safeInviterName}</strong> lädt dich ein, der Familie <strong>${safeFamilyName}</strong> beizutreten.</p>
        </td></tr>
        <tr><td align="center" style="padding-bottom:32px">
          <a href="${settingsUrl}" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 32px;border-radius:12px">Einladung ansehen</a>
        </td></tr>
        <tr><td style="border-top:1px solid #f5f5f4;padding-top:24px">
          <p style="margin:0;font-size:12px;color:#a8a29e;line-height:1.6">Melde dich bei Mise en Place an und akzeptiere oder lehne die Einladung in deinen Einstellungen ab.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `${inviterName} lädt dich ein, der Familie "${familyName}" bei Mise en Place beizutreten.\n\nÖffne die App und akzeptiere die Einladung in deinen Einstellungen:\n${settingsUrl}`;

  // Best effort: the invitation is already stored and shows up in the
  // invitee's settings, so a failed mail must not turn the request into a 500.
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM ?? "Mise en Place <noreply@mise-en-place.app>",
        to: inviteeEmail,
        subject: `${inviterName} lädt dich zur Familie ${familyName} ein`,
        html,
        text,
      }),
    });
  } catch (err) {
    console.error("Failed to send invitation email:", err);
    return;
  }

  if (!res.ok) {
    // Not every error body is JSON (HTML error page, proxy response).
    const error = await res.json().catch(() => ({ status: res.status }));
    console.error("Failed to send invitation email:", error);
  }
}

const inviteSchema = z.object({ email: z.string().email() });

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // Every branch below sends a real email (via Resend); without a limit this
  // route lets any authenticated user repeatedly email-bomb an arbitrary
  // address at the app's cost/reputation (the "existing invitation" branch
  // resends on every call with no throttle otherwise).
  if (!(await checkRateLimit(user.id, "family_invite", 60 * 60_000, 10))) {
    return apiError("rate_limited", 429);
  }

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) return apiError("invalid_email", 400);

  const targetEmail = parsed.data.email.toLowerCase();

  const [invitee, family] = await Promise.all([
    prisma.user.findUnique({
      where: { email: targetEmail },
      select: { id: true, name: true, email: true, familyId: true },
    }),
    prisma.family.findUnique({ where: { id: user.familyId }, select: { name: true } }),
  ]);

  if (invitee) {
    if (invitee.id === user.id) return apiError("cannot_invite_self", 400);
    if (invitee.familyId === user.familyId) return apiError("already_in_family", 400);
  }

  // Check for existing pending invitation (registered or not)
  const existingByUser = invitee
    ? await prisma.invitation.findUnique({
        where: { familyId_inviteeId_status: { familyId: user.familyId, inviteeId: invitee.id, status: "pending" } },
      })
    : null;
  const existingByEmail = !invitee
    ? await prisma.invitation.findFirst({
        where: { familyId: user.familyId, inviteeEmail: targetEmail, status: "pending" },
      })
    : null;

  const existing = existingByUser ?? existingByEmail;

  if (existing) {
    if (family) {
      await sendInvitationEmail({
        inviteeEmail: targetEmail,
        inviterName: user.name ?? "Jemand",
        familyName: family.name,
      });
    }
    return NextResponse.json({ ok: true });
  }

  await prisma.invitation.create({
    data: {
      familyId: user.familyId,
      inviterId: user.id,
      inviteeId: invitee?.id ?? null,
      inviteeEmail: invitee ? undefined : targetEmail,
    },
  });

  if (family) {
    await sendInvitationEmail({
      inviteeEmail: targetEmail,
      inviterName: user.name ?? "Jemand",
      familyName: family.name,
    });
  }

  return NextResponse.json({ ok: true });
}
