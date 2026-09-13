import { timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Auth für Agenten-Endpunkte (/api/agent/*): ein geteiltes Secret im
 * Authorization-Header, das auf den Familien-Account gemappt wird. Kein
 * next-auth, weil der Aufrufer kein Browser ist, sondern das KI-Telefon.
 */
export async function requireAgentAuth(): Promise<{ familyId: string; userId: string } | null> {
  const AGENT_SECRET = process.env.AGENT_SECRET;
  const FAMILY_EMAIL = process.env.AGENT_FAMILY_EMAIL;

  const headersList = await headers();
  const auth = headersList.get("authorization");
  if (!auth || !AGENT_SECRET || !timingSafeStringEqual(auth, `Bearer ${AGENT_SECRET}`)) return null;
  if (!FAMILY_EMAIL) return null;

  const user = await prisma.user.findUnique({
    where: { email: FAMILY_EMAIL },
    select: { id: true, familyId: true },
  });
  if (!user?.familyId) return null;
  return { familyId: user.familyId, userId: user.id };
}
