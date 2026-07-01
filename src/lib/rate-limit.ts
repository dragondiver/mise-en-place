import { prisma } from "./prisma";

// DB-backed so the limit holds across server instances and restarts
// (an in-memory Map would reset per process and not be shared on Railway's
// multi-instance scaling).
export async function checkRateLimit(
  userId: string,
  action: string,
  windowMs: number,
  max: number
): Promise<boolean> {
  const windowStart = new Date(Date.now() - windowMs);
  const count = await prisma.rateLimitLog.count({
    where: { userId, action, createdAt: { gte: windowStart } },
  });
  if (count >= max) return false;
  await prisma.rateLimitLog.create({ data: { userId, action } });
  return true;
}
