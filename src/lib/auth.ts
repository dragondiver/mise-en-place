import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./prisma";
import { consumeCode } from "./otp";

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
    Credentials({
      id: "email-otp",
      name: "Email OTP",
      credentials: {
        email: { label: "Email", type: "email" },
        code: { label: "Code", type: "text" },
      },
      async authorize(credentials) {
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
          if (!invite || invite.usedAt) return null;
          const fallbackName = email.split("@")[0] ?? "Koch";
          user = await prisma.user.create({
            data: { email, name: fallbackName, emailVerified: new Date() },
            select: { id: true, email: true, name: true },
          });
        }
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (!email) return false;

      const adminEmails = (process.env.ADMIN_EMAILS ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);

      // Admins always allowed
      if (adminEmails.includes(email)) return true;

      // Look up user by email — reliable for both OAuth and Email OTP
      const dbUser = await prisma.user.findUnique({
        where: { email },
        select: { id: true, familyId: true, name: true, role: true },
      });

      if (dbUser) {
        // Returning user — create family if missing, wire up pending invitations
        if (!dbUser.familyId) {
          const firstName = user.name?.split(" ")[0] ?? "Meine";
          const family = await prisma.family.create({
            data: { name: `${firstName} Familie` },
          });
          await prisma.user.update({ where: { id: dbUser.id }, data: { familyId: family.id } });
        }
        await prisma.invitation.updateMany({
          where: { inviteeEmail: email, inviteeId: null, status: "pending" },
          data: { inviteeId: dbUser.id, inviteeEmail: null },
        });
        return true;
      }

      // New user — must have a valid site invite
      const invite = await prisma.siteInvite.findUnique({ where: { email } });
      if (!invite || invite.usedAt) return "/login?error=NotInvited";

      await prisma.siteInvite.update({ where: { email }, data: { usedAt: new Date() } });
      return true;
    },
    async jwt({ token, user, trigger }) {
      if (user || trigger === "update" || !token.familyId || !token.role) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.sub! },
          select: { name: true, email: true, emailVerified: true, familyId: true, locale: true, role: true },
        });
        if (dbUser) {
          // Sync admin role from ADMIN_EMAILS env var (works for existing sessions too).
          // Gated on emailVerified as defense in depth: only addresses whose
          // ownership was proven (OTP login, Google, or the code-confirmed
          // email change in PUT /api/user) can pick up the admin role here.
          // Self-service changes to an ADMIN_EMAILS address are refused outright.
          const adminEmails = (process.env.ADMIN_EMAILS ?? "")
            .split(",")
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean);
          let role = dbUser.role;
          if (
            dbUser.emailVerified &&
            adminEmails.includes(dbUser.email?.toLowerCase() ?? "") &&
            role !== "admin"
          ) {
            await prisma.user.update({ where: { id: token.sub! }, data: { role: "admin" } });
            role = "admin";
          }
          token.name = dbUser.name;
          token.email = dbUser.email;
          token.familyId = dbUser.familyId;
          token.locale = dbUser.locale;
          token.role = role;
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
      session.user.role = (token.role as string) ?? "user";
      return session;
    },
  },
});
