// @vitest-environment node
/**
 * "Nicht eingeladen" im echten Auth.js-Anmeldefluss. Auth.js erkennt den Fall
 * mit `error instanceof CredentialsSignin` gegen die eigene Kopie der Klasse
 * und reicht dann `code=NotInvited` an den Client durch (login/page.tsx wertet
 * ihn aus). Stammt `CredentialsSignin` in otp-authorize.ts aus einer anderen
 * Kopie von @auth/core als die, die next-auth mitbringt, greift das nicht
 * mehr, und der Nutzer sieht stattdessen "Configuration" ohne Code.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { Auth, skipCSRFCheck } from "@auth/core";
import Credentials from "@auth/core/providers/credentials";
import { CredentialsSignin } from "@auth/core/errors";

vi.mock("@/lib/otp", () => ({ consumeCode: vi.fn(async () => true) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => null), create: vi.fn() },
    siteInvite: { findUnique: vi.fn(async () => null) },
  },
}));

import { authorizeEmailOtp, NotInvitedError } from "@/lib/otp-authorize";

async function signIn(): Promise<URL> {
  const body = new URLSearchParams({ email: "fremd@test.example", code: "123456" });
  const res = await Auth(
    new Request("http://localhost:3000/api/auth/callback/email-otp", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    }),
    {
      secret: "test-secret",
      basePath: "/api/auth",
      trustHost: true,
      skipCSRFCheck,
      logger: { error() {}, warn() {}, debug() {} },
      providers: [
        Credentials({
          id: "email-otp",
          credentials: { email: {}, code: {} },
          authorize: authorizeEmailOtp,
        }),
      ],
    },
  );
  if (!res.headers.get("location")) throw new Error(`keine Weiterleitung: ${res.status} ${await res.text()}`);
  return new URL(res.headers.get("location") ?? "http://missing.invalid/");
}

describe("Anmeldefluss: nicht eingeladen", () => {
  it("Auth.js meldet error=CredentialsSignin und code=NotInvited", async () => {
    const url = await signIn();
    expect(url.searchParams.get("error")).toBe("CredentialsSignin");
    expect(url.searchParams.get("code")).toBe("NotInvited");
  });

  it("NotInvitedError ist eine CredentialsSignin aus der Kopie von next-auth", () => {
    const err = new NotInvitedError();
    expect(err).toBeInstanceOf(CredentialsSignin);

    // Dieselbe Datei, die next-auth auflöst, nicht nur dieselbe Version.
    const requireFromNextAuth = createRequire(createRequire(import.meta.url).resolve("next-auth"));
    const viaNextAuth = requireFromNextAuth.resolve("@auth/core/errors");
    const viaApp = createRequire(import.meta.url).resolve("@auth/core/errors");
    expect(viaApp).toBe(viaNextAuth);
  });
});
