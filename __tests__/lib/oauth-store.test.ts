/**
 * Unit-Tests für die reinen Funktionen des OAuth-Speichers — alles, was
 * ohne Datenbank prüfbar ist. Die Wege mit DB (Code einlösen, Token
 * widerrufen) stehen in __tests__/api/mcp.integration.test.ts.
 */
import { describe, it, expect } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import {
  hashSecret,
  normalizeScopes,
  pkceChallengeFor,
  clientSecretMatches,
  SUPPORTED_SCOPES,
  ACCESS_TOKEN_TTL_SECONDS,
} from "@/lib/oauth/store";

describe("hashSecret", () => {
  it("erzeugt den SHA-256-Hex-Hash", () => {
    expect(hashSecret("geheim")).toBe(createHash("sha256").update("geheim").digest("hex"));
  });

  it("gibt für denselben Wert denselben Hash", () => {
    expect(hashSecret("abc")).toBe(hashSecret("abc"));
  });

  it("gibt für verschiedene Werte verschiedene Hashes", () => {
    expect(hashSecret("abc")).not.toBe(hashSecret("abd"));
  });
});

describe("pkceChallengeFor", () => {
  it("entspricht base64url(sha256(verifier)) aus RFC 7636", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const erwartet = createHash("sha256").update(verifier).digest("base64url");
    expect(pkceChallengeFor(verifier)).toBe(erwartet);
  });

  it("liefert base64url ohne Padding", () => {
    const challenge = pkceChallengeFor(randomBytes(32).toString("base64url"));
    expect(challenge).not.toContain("=");
    expect(challenge).not.toContain("+");
    expect(challenge).not.toContain("/");
  });

  it("ein falscher Verifier ergibt eine andere Challenge", () => {
    expect(pkceChallengeFor("richtig")).not.toBe(pkceChallengeFor("falsch"));
  });
});

describe("normalizeScopes", () => {
  it("nimmt die unterstützten Scopes", () => {
    expect(normalizeScopes("recipes.read recipes.write")).toEqual([
      "recipes.read",
      "recipes.write",
    ]);
  });

  it("verwirft Unbekanntes, statt die Anmeldung scheitern zu lassen", () => {
    // claude.ai fragt gelegentlich Standard-Scopes wie offline_access mit an.
    expect(normalizeScopes("recipes.read offline_access profile")).toEqual(["recipes.read"]);
  });

  it("fällt ohne Angabe auf Lesen zurück — die harmlosere Vorgabe", () => {
    expect(normalizeScopes("")).toEqual(["recipes.read"]);
    expect(normalizeScopes(null)).toEqual(["recipes.read"]);
    expect(normalizeScopes(undefined)).toEqual(["recipes.read"]);
  });

  it("fällt auf Lesen zurück, wenn nichts Bekanntes dabei ist", () => {
    expect(normalizeScopes("admin sudo")).toEqual(["recipes.read"]);
  });

  it("entfernt Doppelungen", () => {
    expect(normalizeScopes("recipes.read recipes.read")).toEqual(["recipes.read"]);
  });

  it("kennt genau zwei Scopes", () => {
    expect([...SUPPORTED_SCOPES]).toEqual(["recipes.read", "recipes.write"]);
  });
});

describe("clientSecretMatches", () => {
  const publicClient = {
    id: "1",
    clientId: "c",
    clientSecret: null,
    name: "Public",
    redirectUris: [],
  };

  it("ein Public Client braucht kein Secret — PKCE ist sein Nachweis", () => {
    expect(clientSecretMatches(publicClient, null)).toBe(true);
  });

  it("ein mitgeschicktes Secret stört einen Public Client nicht", () => {
    expect(clientSecretMatches(publicClient, "egal")).toBe(true);
  });

  it("ein confidential Client braucht das richtige Secret", () => {
    const client = { ...publicClient, clientSecret: hashSecret("s3cret") };
    expect(clientSecretMatches(client, "s3cret")).toBe(true);
    expect(clientSecretMatches(client, "falsch")).toBe(false);
    expect(clientSecretMatches(client, null)).toBe(false);
  });
});

describe("Token-Lebensdauer", () => {
  it("hält den Access-Token 30 Tage", () => {
    // Bewusst lang: bei claude.ai-Connectoren wird der Refresh-Grant nicht
    // zuverlässig benutzt (anthropics/claude-ai-mcp#247). Kürzer hiesse,
    // dass der Connector nach Ablauf stumm tot ist.
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(30 * 24 * 60 * 60);
  });
});
