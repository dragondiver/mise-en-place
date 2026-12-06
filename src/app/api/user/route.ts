import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { consumeCode } from "@/lib/otp";
import { emailChangeIdentifier, rejectNewEmail } from "@/lib/email-change";
import { z } from "zod";

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
  // Required together with `email`: the one-time code that
  // POST /api/user/email-change mailed to the new address.
  code: z.string().regex(/^\d{6}$/).optional(),
});

export async function PUT(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const data: Record<string, string | Date | null> = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.email !== undefined) {
    const newEmail = parsed.data.email.trim().toLowerCase();

    if (!parsed.data.code) {
      return apiError("email_code_required", 400);
    }
    // The code was mailed to newEmail by POST /api/user/email-change; a
    // matching code proves the user controls that mailbox.
    const ok = await consumeCode(emailChangeIdentifier(user.id, newEmail), parsed.data.code);
    if (!ok) {
      return apiError("email_code_invalid", 400);
    }

    // Re-check at confirmation time: ADMIN_EMAILS may have changed and the
    // address may have been taken while the code was in flight.
    const rejection = await rejectNewEmail(user.id, newEmail);
    if (rejection) return apiError(rejection, 400);

    data.email = newEmail;
    // Ownership of the new address was just proven with the code.
    data.emailVerified = new Date();
  }

  if (Object.keys(data).length === 0) {
    return apiError("no_valid_fields", 400);
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    select: { id: true, name: true, email: true },
    data,
  });

  return NextResponse.json(updated);
}
