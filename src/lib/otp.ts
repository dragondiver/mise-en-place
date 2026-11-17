import crypto from "crypto";
import { prisma } from "./prisma";

const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;

// RateLimitLog actions of the login flow. send-code counts the first one,
// consumeCode the second and resets both after a successful verification.
export const ACTION_SEND_CODE = "auth_send_code";
export const ACTION_VERIFY_CODE_FAIL = "auth_verify_code_fail";

export function generateCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function storeCode(email: string, code: string): Promise<void> {
  const identifier = normalizeEmail(email);
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: {
      identifier,
      token: hashCode(code),
      expires: new Date(Date.now() + CODE_TTL_MS),
    },
  });
}

export async function consumeCode(email: string, code: string): Promise<boolean> {
  const identifier = normalizeEmail(email);
  const token = await prisma.verificationToken.findUnique({
    where: { identifier_token: { identifier, token: hashCode(code) } },
  });
  if (!token) {
    // Count failed attempts in the active window; lock out after MAX_ATTEMPTS
    const attempts = await prisma.rateLimitLog.count({
      where: {
        userId: identifier,
        action: ACTION_VERIFY_CODE_FAIL,
        createdAt: { gte: new Date(Date.now() - CODE_TTL_MS) },
      },
    });
    if (attempts >= MAX_ATTEMPTS) {
      await prisma.verificationToken.deleteMany({ where: { identifier } });
    } else {
      await prisma.rateLimitLog.create({
        data: { userId: identifier, action: ACTION_VERIFY_CODE_FAIL },
      });
    }
    return false;
  }
  if (token.expires < new Date()) {
    await prisma.verificationToken.deleteMany({ where: { identifier } });
    return false;
  }
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  // A correct code resets the failed-attempt count and the send limit for this
  // address: whoever holds the code reads that mailbox, so the flood protection
  // has done its job.
  await prisma.rateLimitLog.deleteMany({
    where: { userId: identifier, action: { in: [ACTION_VERIFY_CODE_FAIL, ACTION_SEND_CODE] } },
  });
  return true;
}
