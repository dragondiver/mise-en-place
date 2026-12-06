import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { generateCode, storeCode } from "@/lib/otp";
import { sendOtpEmail } from "@/lib/otp-mail";
import { emailChangeIdentifier, rejectNewEmail } from "@/lib/email-change";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_PER_WINDOW = 3;

const schema = z.object({ email: z.string().email() });

/**
 * Step 1 of changing the account email: mail a one-time code to the *new*
 * address. The change itself happens in PUT /api/user once the user proves
 * they received the code — otherwise a typo would lock them out, because
 * login also runs via a code to the stored address.
 */
export async function POST(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_email", 400);
  const newEmail = parsed.data.email.trim().toLowerCase();

  if (newEmail === user.email?.toLowerCase()) {
    return apiError("email_unchanged", 400);
  }
  const rejection = await rejectNewEmail(user.id, newEmail);
  if (rejection) return apiError(rejection, 400);

  const windowStart = new Date(Date.now() - WINDOW_MS);
  const recent = await prisma.rateLimitLog.count({
    where: { userId: user.id, action: "email_change_send_code", createdAt: { gte: windowStart } },
  });
  if (recent >= MAX_PER_WINDOW) {
    return apiError("rate_limited", 429);
  }
  await prisma.rateLimitLog.create({ data: { userId: user.id, action: "email_change_send_code" } });

  const code = generateCode();
  await storeCode(emailChangeIdentifier(user.id, newEmail), code);

  if (!(await sendOtpEmail(newEmail, code, "email-change"))) {
    return apiError("email_send_failed", 500);
  }

  return NextResponse.json({ ok: true });
}
