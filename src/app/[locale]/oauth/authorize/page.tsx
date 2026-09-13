/**
 * Zustimmungsseite für den MCP-Connector.
 *
 * Bewusst eine Seite und kein API-Endpunkt: so greift das Auth-Gate in
 * src/proxy.ts und schickt einen nicht angemeldeten Nutzer erst durch den
 * normalen Login (E-Mail-Code) — mit `callbackUrl` zurück hierher. Wer hier
 * ankommt, ist also angemeldet, und wir wissen, in wessen Namen der
 * Connector später handeln soll.
 */
import { getTranslations } from "next-intl/server";
import { requireFamily } from "@/lib/auth-helpers";
import { getClient, normalizeScopes } from "@/lib/oauth/store";

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * Der Fehlerfall ohne Weiterleitung.
 *
 * Solange redirect_uri nicht als zum Client gehörig bestätigt ist, darf
 * nichts dorthin zurückgeschickt werden — sonst wird diese Seite zum
 * offenen Weiterleiter. Also bleibt der Fehler hier stehen.
 */
function Fehler({ titel, text }: { titel: string; text: string }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">{titel}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300">{text}</p>
    </main>
  );
}

export default async function AuthorizePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "oauth" });

  const user = await requireFamily();
  if (!user) return <Fehler titel={t("errorTitle")} text={t("noFamily")} />;

  const clientId = first(sp, "client_id");
  const redirectUri = first(sp, "redirect_uri");
  const responseType = first(sp, "response_type");
  const codeChallenge = first(sp, "code_challenge");
  const codeChallengeMethod = first(sp, "code_challenge_method") || "S256";

  const client = clientId ? await getClient(clientId) : null;
  if (!client) return <Fehler titel={t("errorTitle")} text={t("unknownClient")} />;
  if (!client.redirectUris.includes(redirectUri)) {
    return <Fehler titel={t("errorTitle")} text={t("badRedirect")} />;
  }
  if (responseType !== "code") {
    return <Fehler titel={t("errorTitle")} text={t("badResponseType")} />;
  }
  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return <Fehler titel={t("errorTitle")} text={t("pkceRequired")} />;
  }

  const scopes = normalizeScopes(first(sp, "scope"));

  // Alles Weitere läuft über ein normales Formular an /api/oauth/authorize.
  // Kein Client-JavaScript nötig — und `form-action 'self'` aus der CSP in
  // next.config.ts bleibt erfüllt, weil das Ziel die eigene Herkunft ist.
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{t("title", { client: client.name })}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {t("signedInAs", { name: user.name || user.email })}
        </p>
      </div>

      <ul className="space-y-2 rounded-lg border border-gray-200 p-4 text-sm dark:border-gray-700">
        {scopes.map((scope) => (
          <li key={scope} className="flex gap-2">
            <span aria-hidden>•</span>
            {/* Die Message-Schlüssel heissen "read"/"write", nicht
                "recipes.read": next-intl trennt Schlüssel am Punkt, ein
                literaler Schlüssel mit Punkt ist darüber nicht erreichbar
                und der Nutzer bekäme den rohen Schlüssel zu sehen. */}
            <span>{t(scope === "recipes.write" ? "scope.write" : "scope.read")}</span>
          </li>
        ))}
      </ul>

      <form method="post" action="/api/oauth/authorize" className="flex flex-col gap-3">
        <input type="hidden" name="client_id" value={clientId} />
        <input type="hidden" name="redirect_uri" value={redirectUri} />
        <input type="hidden" name="scope" value={scopes.join(" ")} />
        <input type="hidden" name="state" value={first(sp, "state")} />
        <input type="hidden" name="code_challenge" value={codeChallenge} />
        <input type="hidden" name="code_challenge_method" value={codeChallengeMethod} />
        <input type="hidden" name="resource" value={first(sp, "resource")} />

        <button
          type="submit"
          name="decision"
          value="allow"
          className="rounded-lg bg-emerald-600 px-4 py-3 font-medium text-white hover:bg-emerald-700"
        >
          {t("allow")}
        </button>
        <button
          type="submit"
          name="decision"
          value="deny"
          className="rounded-lg border border-gray-300 px-4 py-3 font-medium hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-800"
        >
          {t("deny")}
        </button>
      </form>
    </main>
  );
}
