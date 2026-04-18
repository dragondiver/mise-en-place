import { NextRequest, NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validators";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });
  if (existing) {
    return NextResponse.json(
      { error: "Email already registered" },
      { status: 409 }
    );
  }

  const passwordHash = await bcryptjs.hash(parsed.data.password, 12);

  const { newUser } = await prisma.$transaction(async (tx) => {
    const family = await tx.family.create({
      data: { name: parsed.data.familyName },
    });
    const newUser = await tx.user.create({
      data: {
        email: parsed.data.email,
        name: parsed.data.name,
        passwordHash,
        familyId: family.id,
      },
    });
    return { newUser };
  });

  return NextResponse.json(
    { id: newUser.id, email: newUser.email },
    { status: 201 }
  );
}
