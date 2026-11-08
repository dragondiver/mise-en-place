import type { NextRequest } from "next/server";
import { handlers } from "@/lib/auth";
import { withPublicOrigin } from "@/lib/public-request";

// next-auth soll die öffentliche Adresse sehen, nicht localhost:8080 hinter
// dem Railway-Proxy (siehe src/lib/public-request.ts).
export function GET(req: NextRequest) {
  return handlers.GET(withPublicOrigin(req));
}

export function POST(req: NextRequest) {
  return handlers.POST(withPublicOrigin(req));
}
