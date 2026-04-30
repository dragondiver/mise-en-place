import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Resend from "next-auth/providers/resend";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./prisma";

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
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      if (user.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: user.id },
          select: { familyId: true, name: true },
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
