/**
 * Die Entscheidung aus der Zustimmungsseite entgegennehmen.
 *
 * Nur POST: ein GET hierher waere ein Einfallstor, um per Link im Namen
 * eines angemeldeten Nutzers Zugriff zu erteilen. Das Auth-Gate in
 * src/proxy.ts verlangt fuer /api/* ohnehin eine Session — wer hier
 * ankommt, ist angemeldet.
 */
import { requireFamily } from "@/lib/auth-helpers";
import { createAuthCode, getClient, normalizeScopes } from "@/lib/oauth/store";
import { resourceUrl } from "@/lib/oauth/config";

export async function POST(request: Request) {
  const user = await requireFamily();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const form = new URLSearchParams(await request.text());
  const clientId = form.get("client_id") ?? "";
  const redirectUri = form.get("redirect_uri") ?? "";
  const state = form.get("state") ?? "";

  const client = await getClient(clientId);
  // Erst pruefen, ob die redirect_uri wirklich zu diesem Client gehoert —
  // vorher darf nichts dorthin zurueckgeschickt werden, auch kein Fehler.
  // Sonst wird dieser Endpunkt zum offenen Weiterleiter.
  if (!client || !client.redirectUris.includes(redirectUri)) {
    return Response.json(
      { error: "invalid_request", error_description: "client_id oder redirect_uri ungültig" },
      { status: 400 },
    );
  }

  const ziel = new URL(redirectUri);
  if (state) ziel.searchParams.set("state", state);

  if (form.get("decision") !== "allow") {
    ziel.searchParams.set("error", "access_denied");
    ziel.searchParams.set("error_description", "Zugriff wurde abgelehnt");
    return Response.redirect(ziel, 303);
  }

  const codeChallenge = form.get("code_challenge") ?? "";
  const codeChallengeMethod = form.get("code_challenge_method") ?? "S256";
  if (!codeChallenge || codeChallengeMethod !== "S256") {
    ziel.searchParams.set("error", "invalid_request");
    ziel.searchParams.set("error_description", "PKCE mit S256 ist erforderlich");
    return Response.redirect(ziel, 303);
  }

  // Die angefragte Ressource nur uebernehmen, wenn sie auf diesen Server
  // zeigt. Ein Token, das jemand fuer eine fremde Ressource ausstellen
  // laesst, soll hier nicht entstehen.
  const angefragteRessource = form.get("resource");
  const eigeneRessource = resourceUrl(request);
  const resource =
    angefragteRessource && angefragteRessource.startsWith(eigeneRessource)
      ? angefragteRessource
      : eigeneRessource;

  const code = await createAuthCode({
    clientDbId: client.id,
    userId: user.id,
    redirectUri,
    scope: normalizeScopes(form.get("scope")),
    codeChallenge,
    codeChallengeMethod,
    resource,
  });

  ziel.searchParams.set("code", code);
  return Response.redirect(ziel, 303);
}
