import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { publicOrigin, withPublicOrigin } from "@/lib/public-request";

const env = {
  APP_URL: "https://mise-en-place.fhuber.com",
  MCP_ISSUER_URL: "https://mise-en-place-production.up.railway.app",
  RAILWAY_PUBLIC_DOMAIN: "mise-en-place-production.up.railway.app",
} as unknown as NodeJS.ProcessEnv;

function req(host?: string) {
  const headers = new Headers();
  if (host) headers.set("x-forwarded-host", host);
  return new NextRequest("https://localhost:8080/api/auth/providers?x=1", { headers });
}

describe("publicOrigin", () => {
  it("nimmt die neue Domain", () => {
    expect(publicOrigin(req("mise-en-place.fhuber.com").headers, env)).toBe("https://mise-en-place.fhuber.com");
  });

  it("nimmt die Railway-Adresse", () => {
    expect(publicOrigin(req("mise-en-place-production.up.railway.app").headers, env)).toBe(
      "https://mise-en-place-production.up.railway.app",
    );
  });

  it("ignoriert fremde Hosts und fällt auf APP_URL zurück", () => {
    expect(publicOrigin(req("evil.example").headers, env)).toBe("https://mise-en-place.fhuber.com");
  });

  it("fällt ohne Header auf APP_URL zurück", () => {
    expect(publicOrigin(req().headers, env)).toBe("https://mise-en-place.fhuber.com");
  });
});

describe("withPublicOrigin", () => {
  it("ersetzt localhost:8080 und behält Pfad und Query", () => {
    expect(withPublicOrigin(req("mise-en-place.fhuber.com"), env).url).toBe(
      "https://mise-en-place.fhuber.com/api/auth/providers?x=1",
    );
  });

  it("lässt die Anfrage in Ruhe, wenn NEXTAUTH_URL gesetzt ist", () => {
    const r = req("mise-en-place.fhuber.com");
    expect(withPublicOrigin(r, { ...env, NEXTAUTH_URL: "http://localhost:3000" })).toBe(r);
  });
});
