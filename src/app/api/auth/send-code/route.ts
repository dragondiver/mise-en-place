import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTION_SEND_CODE, generateCode, storeCode } from "@/lib/otp";
import { sendOtpEmail } from "@/lib/otp-mail";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_PER_WINDOW = 3;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const rawEmail = body?.email;
  if (typeof rawEmail !== "string" || !rawEmail.includes("@")) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }
  const email = rawEmail.trim().toLowerCase();

  const windowStart = new Date(Date.now() - WINDOW_MS);
  const recent = await prisma.rateLimitLog.count({
    where: { userId: email, action: ACTION_SEND_CODE, createdAt: { gte: windowStart } },
  });
  if (recent >= MAX_PER_WINDOW) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  await prisma.rateLimitLog.create({ data: { userId: email, action: ACTION_SEND_CODE } });

  const code = generateCode();
  await storeCode(email, code);

  if (!(await sendOtpEmail(email, code, "send-code"))) {
    return NextResponse.json({ error: "Email send failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
