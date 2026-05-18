import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return NextResponse.json({ status: "ok" });
    } catch (err) {
      if (attempt === 3) {
        const message = err instanceof Error ? err.message : "DB unreachable";
        return NextResponse.json({ status: "error", message }, { status: 503 });
      }
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
}
