import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Resend from "next-auth/providers/resend";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./prisma";

function magicLinkEmail(url: string) {
  return {
    subject: "Dein Anmeldelink für Mise en Place",
    html: `<!DOCTYPE html>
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
          <p style="margin:0;font-size:15px;color:#44403c;line-height:1.6">Klick auf den Button um dich anzumelden. Der Link ist 24 Stunden gültig.</p>
        </td></tr>
        <tr><td align="center" style="padding-bottom:32px">
          <a href="${url}" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 32px;border-radius:12px">Jetzt anmelden</a>
        </td></tr>
        <tr><td style="border-top:1px solid #f5f5f4;padding-top:24px">
          <p style="margin:0;font-size:12px;color:#a8a29e;line-height:1.6">Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:<br><a href="${url}" style="color:#d97706;word-break:break-all">${url}</a></p>
          <p style="margin:16px 0 0;font-size:12px;color:#a8a29e">Falls du diesen Link nicht angefordert hast, kannst du diese Email ignorieren.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    text: `Dein Anmeldelink für Mise en Place\n\nKlick auf diesen Link um dich anzumelden (gültig 24 Stunden):\n${url}\n\nFalls du diesen Link nicht angefordert hast, kannst du diese Email ignorieren.`,
  };
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      checks: ["state"],
    }),
    Resend({
      apiKey: process.env.RESEND_API_KEY,
      from: process.env.EMAIL_FROM ?? "Mise en Place <noreply@mise-en-place.app>",
      sendVerificationRequest: async ({ identifier, url, provider }) => {
        const { subject, html, text } = magicLinkEmail(url);
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${provider.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ from: provider.from, to: identifier, subject, html, text }),
        });
        if (!res.ok) {
          const error = await res.json();
          throw new Error(JSON.stringify(error));
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      if (user.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: user.id },
          select: { familyId: true, name: true, email: true },
        });
        if (dbUser && !dbUser.familyId) {
          const firstName = dbUser.name?.split(" ")[0] ?? "Meine";
          const family = await prisma.family.create({
            data: { name: `${firstName} Familie` },
          });
          await prisma.user.update({
            where: { id: user.id },
            data: { familyId: family.id },
          });
        }
        // Wire up any email-based invitations to this user's account
        if (dbUser?.email) {
          await prisma.invitation.updateMany({
            where: { inviteeEmail: dbUser.email, inviteeId: null, status: "pending" },
            data: { inviteeId: user.id, inviteeEmail: null },
          });
        }
      }
      return true;
    },
    async jwt({ token, user, trigger }) {
      if (user || trigger === "update" || !token.familyId) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.sub! },
          select: { name: true, email: true, familyId: true, locale: true },
        });
        if (dbUser) {
          token.name = dbUser.name;
          token.email = dbUser.email;
          token.familyId = dbUser.familyId;
          token.locale = dbUser.locale;
        }
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.sub!;
      session.user.name = token.name as string;
      session.user.email = token.email as string;
      session.user.familyId = token.familyId as string;
      session.user.locale = token.locale as string;
      return session;
    },
  },
});
