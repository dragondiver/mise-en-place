import { CredentialsSignin } from "@auth/core/errors";
import { prisma } from "./prisma";
import { consumeCode } from "./otp";

/** Fehlerart für „Code stimmt, Adresse ist aber nicht eingeladen“. */
export class NotInvitedError extends CredentialsSignin {
  code = "NotInvited";
}

/**
 * authorize-Logik des E-Mail-Code-Logins. Reihenfolge bewusst: erst der Code,
 * dann die Einladung. Ein falscher Code liefert weiter nur `null`
 * („Code ungültig“), sonst ließe sich abfragen, wer eingeladen ist.
 */
export async function authorizeEmailOtp(credentials: Partial<Record<string, unknown>> | undefined) {
  const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
  const code = typeof credentials?.code === "string" ? credentials.code.trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return null;

  const ok = await consumeCode(email, code);
  if (!ok) return null;

  let user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true },
  });
  if (!user) {
    // Check siteInvite before creating user (signIn callback also checks; this prevents leak)
    const invite = await prisma.siteInvite.findUnique({ where: { email } });
    if (!invite || invite.usedAt) throw new NotInvitedError();
    const fallbackName = email.split("@")[0] ?? "Koch";
    user = await prisma.user.create({
      data: { email, name: fallbackName, emailVerified: new Date() },
      select: { id: true, email: true, name: true },
    });
  }
  return { id: user.id, email: user.email, name: user.name };
}
