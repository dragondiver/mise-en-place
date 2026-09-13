/**
 * OAuth-Speicher für den MCP-Connector.
 *
 * claude.ai registriert sich selbst (Dynamic Client Registration), schickt
 * den Nutzer durch den Authorization-Code-Flow mit PKCE und bekommt ein
 * Token, das im Namen dieses Nutzers handelt. Damit sieht jeder nur die
 * Rezepte seiner eigenen Familie — anders als auf dem Agenten-Pfad
 * (`/api/agent/*`), wo ein geteiltes Secret auf eine fest eingestellte
 * Familie zeigt.
 *
 * Codes und Tokens liegen nur als SHA-256-Hash in der Datenbank. Wer die DB
 * liest, kann damit keinen Connector übernehmen. Der Vergleich läuft über
 * den Hash-Index, nicht über einen Scan — deshalb ist er hier nicht
 * zusätzlich timing-safe: ein Hash-Lookup verrät über die Laufzeit nichts
 * über das Geheimnis, das ihn erzeugt hat.
 */
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Lange Lebensdauer mit Absicht: bei claude.ai-Connectoren ist dokumentiert,
 * dass der Refresh-Grant nicht zuverlässig benutzt wird und ein Connector
 * nach Ablauf des Access-Tokens dauerhaft unbrauchbar wird
 * (anthropics/claude-ai-mcp#247). Refresh-Tokens gibt es trotzdem; die 30
 * Tage sind die Versicherung dagegen, dass der Connector nach einer Stunde
 * stumm tot ist.
 */
export const ACCESS_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60;
/** Ein Authorization Code wird binnen Sekunden eingelöst — 10 Minuten sind grosszügig. */
export const AUTH_CODE_TTL_SECONDS = 10 * 60;

export const SUPPORTED_SCOPES = ["recipes.read", "recipes.write"] as const;
export type Scope = (typeof SUPPORTED_SCOPES)[number];

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Angefragte Scopes auf die unterstützten eindampfen.
 *
 * Unbekannte Scopes werden verworfen statt abgelehnt: claude.ai fragt
 * gelegentlich Standard-Scopes wie `offline_access` mit an, und daran soll
 * die Anmeldung nicht scheitern. Ohne jede Angabe gilt Lesen — das ist die
 * harmlosere Vorgabe.
 */
export function normalizeScopes(requested: string | undefined | null): Scope[] {
  const asked = (requested ?? "").split(/\s+/).filter(Boolean);
  const known = asked.filter((s): s is Scope => (SUPPORTED_SCOPES as readonly string[]).includes(s));
  return known.length > 0 ? Array.from(new Set(known)) : ["recipes.read"];
}

// --- Clients ----------------------------------------------------------

export type RegisteredClient = {
  id: string;
  clientId: string;
  clientSecret: string | null;
  name: string;
  redirectUris: string[];
};

export async function registerClient(input: {
  name: string;
  redirectUris: string[];
  /** Public Clients (PKCE, `token_endpoint_auth_method: "none"`) bekommen kein Secret. */
  confidential: boolean;
}): Promise<RegisteredClient & { plainSecret?: string }> {
  const clientId = randomToken();
  const plainSecret = input.confidential ? randomToken() : undefined;

  const client = await prisma.oAuthClient.create({
    data: {
      clientId,
      clientSecret: plainSecret ? hashSecret(plainSecret) : null,
      name: input.name,
      redirectUris: input.redirectUris,
    },
  });

  return { ...client, plainSecret };
}

export async function getClient(clientId: string): Promise<RegisteredClient | null> {
  return prisma.oAuthClient.findUnique({ where: { clientId } });
}

/**
 * Client-Secret prüfen.
 *
 * Public Clients haben keins; für sie ist PKCE der Nachweis, und ein
 * mitgeschicktes Secret wird ignoriert statt als Fehler gewertet.
 */
export function clientSecretMatches(client: RegisteredClient, provided: string | null): boolean {
  if (!client.clientSecret) return true;
  if (!provided) return false;
  return hashSecret(provided) === client.clientSecret;
}

// --- Authorization Codes ----------------------------------------------

export async function createAuthCode(input: {
  clientDbId: string;
  userId: string;
  redirectUri: string;
  scope: Scope[];
  codeChallenge: string;
  codeChallengeMethod: string;
  resource?: string;
}): Promise<string> {
  const code = randomToken();
  await prisma.oAuthAuthCode.create({
    data: {
      codeHash: hashSecret(code),
      clientId: input.clientDbId,
      userId: input.userId,
      redirectUri: input.redirectUri,
      scope: input.scope.join(" "),
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: input.codeChallengeMethod,
      resource: input.resource,
      expiresAt: new Date(Date.now() + AUTH_CODE_TTL_SECONDS * 1000),
    },
  });
  return code;
}

/** base64url(sha256(verifier)) — die S256-Transformation aus RFC 7636. */
export function pkceChallengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export type ConsumeCodeResult =
  | { ok: true; userId: string; scope: Scope[]; resource: string | null }
  | { ok: false; error: "invalid_grant"; detail: string };

/**
 * Authorization Code einlösen — genau einmal.
 *
 * Ein bereits benutzter Code wird abgewiesen und alle Tokens, die aus ihm
 * entstanden sind, werden widerrufen: ein zweites Einlösen bedeutet, dass
 * der Code abhandengekommen ist.
 */
export async function consumeAuthCode(input: {
  code: string;
  clientDbId: string;
  redirectUri: string;
  codeVerifier: string | null;
}): Promise<ConsumeCodeResult> {
  const row = await prisma.oAuthAuthCode.findUnique({
    where: { codeHash: hashSecret(input.code) },
  });
  if (!row) return { ok: false, error: "invalid_grant", detail: "Code unbekannt" };
  if (row.clientId !== input.clientDbId) {
    return { ok: false, error: "invalid_grant", detail: "Code gehört zu einem anderen Client" };
  }
  if (row.usedAt) {
    await prisma.oAuthToken.updateMany({
      where: { userId: row.userId, clientId: row.clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: false, error: "invalid_grant", detail: "Code wurde schon eingelöst" };
  }
  if (row.expiresAt < new Date()) {
    return { ok: false, error: "invalid_grant", detail: "Code ist abgelaufen" };
  }
  if (row.redirectUri !== input.redirectUri) {
    return { ok: false, error: "invalid_grant", detail: "redirect_uri stimmt nicht überein" };
  }

  if (row.codeChallengeMethod !== "S256") {
    return { ok: false, error: "invalid_grant", detail: "Nur S256 wird unterstützt" };
  }
  if (!input.codeVerifier || pkceChallengeFor(input.codeVerifier) !== row.codeChallenge) {
    return { ok: false, error: "invalid_grant", detail: "code_verifier passt nicht zur challenge" };
  }

  await prisma.oAuthAuthCode.update({
    where: { id: row.id },
    data: { usedAt: new Date() },
  });

  return {
    ok: true,
    userId: row.userId,
    scope: normalizeScopes(row.scope),
    resource: row.resource,
  };
}

// --- Tokens -----------------------------------------------------------

export type IssuedTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
};

export async function issueTokens(input: {
  clientDbId: string;
  userId: string;
  scope: Scope[];
  resource?: string | null;
}): Promise<IssuedTokens> {
  const accessToken = randomToken();
  const refreshToken = randomToken();
  const now = Date.now();

  await prisma.oAuthToken.create({
    data: {
      accessTokenHash: hashSecret(accessToken),
      refreshTokenHash: hashSecret(refreshToken),
      clientId: input.clientDbId,
      userId: input.userId,
      scope: input.scope.join(" "),
      resource: input.resource ?? null,
      expiresAt: new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000),
      refreshExpiresAt: new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1000),
    },
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    scope: input.scope.join(" "),
  };
}

export type VerifiedToken = {
  userId: string;
  familyId: string;
  clientId: string;
  scopes: Scope[];
  expiresAt: Date;
};

/**
 * Access-Token prüfen und zu Nutzer plus Familie auflösen.
 *
 * Gibt `null` für alles, was nicht gültig ist — unbekannt, abgelaufen,
 * widerrufen, oder der Nutzer hat inzwischen keine Familie mehr. Der
 * Aufrufer soll daraus nicht unterscheiden können, welcher Fall vorlag.
 */
export async function verifyAccessToken(token: string): Promise<VerifiedToken | null> {
  const row = await prisma.oAuthToken.findUnique({
    where: { accessTokenHash: hashSecret(token) },
    include: { client: { select: { clientId: true } }, user: { select: { familyId: true } } },
  });
  if (!row) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt < new Date()) return null;
  if (!row.user.familyId) return null;

  return {
    userId: row.userId,
    familyId: row.user.familyId,
    clientId: row.client.clientId,
    scopes: normalizeScopes(row.scope),
    expiresAt: row.expiresAt,
  };
}

export type RefreshResult =
  | { ok: true; tokens: IssuedTokens }
  | { ok: false; error: "invalid_grant"; detail: string };

export async function refreshTokens(input: {
  refreshToken: string;
  clientDbId: string;
  requestedScope?: string | null;
}): Promise<RefreshResult> {
  const row = await prisma.oAuthToken.findUnique({
    where: { refreshTokenHash: hashSecret(input.refreshToken) },
  });
  if (!row) return { ok: false, error: "invalid_grant", detail: "Refresh-Token unbekannt" };
  if (row.clientId !== input.clientDbId) {
    return { ok: false, error: "invalid_grant", detail: "Token gehört zu einem anderen Client" };
  }
  if (row.revokedAt) return { ok: false, error: "invalid_grant", detail: "Token ist widerrufen" };
  if (row.refreshExpiresAt && row.refreshExpiresAt < new Date()) {
    return { ok: false, error: "invalid_grant", detail: "Refresh-Token ist abgelaufen" };
  }

  // Rotation: das alte Paar wird ungültig, sobald ein neues ausgegeben ist.
  await prisma.oAuthToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });

  // Ein Refresh darf die Rechte nicht ausweiten — höchstens einschränken.
  const granted = normalizeScopes(row.scope);
  const requested = input.requestedScope ? normalizeScopes(input.requestedScope) : granted;
  const scope = requested.filter((s) => granted.includes(s));

  return {
    ok: true,
    tokens: await issueTokens({
      clientDbId: row.clientId,
      userId: row.userId,
      scope: scope.length > 0 ? scope : granted,
      resource: row.resource,
    }),
  };
}

/**
 * Ein Token widerrufen.
 *
 * Nach RFC 7009 ist das Widerrufen eines unbekannten Tokens kein Fehler —
 * der Aufrufer soll nicht erfahren, ob es das Token je gab.
 */
export async function revokeToken(token: string): Promise<void> {
  const hash = hashSecret(token);
  await prisma.oAuthToken.updateMany({
    where: { OR: [{ accessTokenHash: hash }, { refreshTokenHash: hash }], revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
