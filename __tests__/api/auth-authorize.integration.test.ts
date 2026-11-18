/**
 * authorize des E-Mail-Code-Logins: richtiger Code ohne Einladung muss als
 * "NotInvited" beim Client ankommen, ein falscher Code weiter als normales
 * "ungültig" (sonst ließe sich abfragen, wer eingeladen ist).
 */
import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  return { prisma: new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) };
});

import { authorizeEmailOtp, NotInvitedError } from "@/lib/otp-authorize";
import { createTestPrisma } from "../helpers/integration";
import { storeCode } from "@/lib/otp";

const prisma = createTestPrisma();
const EMAILS = {
  stranger: "authz-stranger@test.example",
  invited: "authz-invited@test.example",
  member: "authz-member@test.example",
};
const CODE = "123456";

async function clean() {
  const list = Object.values(EMAILS);
  await prisma.verificationToken.deleteMany({ where: { identifier: { in: list } } });
  await prisma.siteInvite.deleteMany({ where: { email: { in: list } } });
  await prisma.user.deleteMany({ where: { email: { in: list } } });
  await prisma.rateLimitLog.deleteMany({ where: { userId: { in: list } } });
}

beforeEach(clean);
afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

describe("authorizeEmailOtp", () => {
  it("wirft NotInvited bei richtigem Code ohne Konto und ohne Einladung", async () => {
    await storeCode(EMAILS.stranger, CODE);
    const err = await authorizeEmailOtp({ email: EMAILS.stranger, code: CODE }).catch((e) => e);
    expect(err).toBeInstanceOf(NotInvitedError);
    expect((err as NotInvitedError).code).toBe("NotInvited");
    expect(await prisma.user.findUnique({ where: { email: EMAILS.stranger } })).toBeNull();
  });

  it("gibt bei falschem Code weiter null zurück, auch ohne Einladung", async () => {
    await storeCode(EMAILS.stranger, CODE);
    expect(await authorizeEmailOtp({ email: EMAILS.stranger, code: "654321" })).toBeNull();
  });

  it("lässt eingeladene Adressen ein und legt das Konto an", async () => {
    await prisma.siteInvite.create({ data: { email: EMAILS.invited } });
    await storeCode(EMAILS.invited, CODE);
    const user = await authorizeEmailOtp({ email: EMAILS.invited, code: CODE });
    expect(user?.email).toBe(EMAILS.invited);
  });

  it("lässt bestehende Konten ohne Einladung ein", async () => {
    await prisma.user.create({ data: { email: EMAILS.member, name: "M" } });
    await storeCode(EMAILS.member, CODE);
    const user = await authorizeEmailOtp({ email: EMAILS.member, code: CODE });
    expect(user?.email).toBe(EMAILS.member);
  });
});
