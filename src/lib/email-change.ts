import { prisma } from "./prisma";

/**
 * Identifier under which the one-time code for an email change is stored in
 * VerificationToken. Binding it to both the user and the new address means a
 * code can only ever confirm the exact address it was mailed to.
 */
export function emailChangeIdentifier(userId: string, newEmail: string): string {
  return `email-change:${userId}:${newEmail.trim().toLowerCase()}`;
}

export function isAdminEmail(email: string): boolean {
  // ADMIN_EMAILS grants the admin role to whoever is signed in under one of
  // these addresses (see auth.ts jwt callback). Even with ownership verified,
  // self-service changes must not be able to claim one of them.
  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return adminEmails.includes(email.trim().toLowerCase());
}

/** Returns an API error code when the address cannot be taken by this user, otherwise null. */
export async function rejectNewEmail(
  userId: string,
  newEmail: string,
): Promise<"email_not_allowed" | "email_in_use" | null> {
  if (isAdminEmail(newEmail)) return "email_not_allowed";
  const existing = await prisma.user.findUnique({ where: { email: newEmail } });
  if (existing && existing.id !== userId) return "email_in_use";
  return null;
}
