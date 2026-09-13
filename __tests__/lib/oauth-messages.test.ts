/**
 * Die Rechte-Texte der Zustimmungsseite muessen ueber next-intl erreichbar
 * sein.
 *
 * Der Fallstrick: next-intl trennt Schluessel am Punkt. Ein literaler
 * Schluessel `"recipes.write"` ist ueber `t("scope.recipes.write")` nicht
 * adressierbar — die Seite zeigt dann still den rohen Schluessel statt des
 * Satzes. Deshalb heissen die Schluessel `read` und `write`.
 */
import { describe, expect, it } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";

const sprachen = { de, en } as const;

describe("oauth-Texte", () => {
  for (const [name, messages] of Object.entries(sprachen)) {
    describe(name, () => {
      it("hat Rechte-Texte unter punktfreien Schluesseln", () => {
        expect(messages.oauth.scope.read).toBeTruthy();
        expect(messages.oauth.scope.write).toBeTruthy();
      });

      it("hat keinen Schluessel mit Punkt im Namen", () => {
        for (const schluessel of Object.keys(messages.oauth.scope)) {
          expect(schluessel, `"${schluessel}" waere ueber next-intl nicht erreichbar`).not.toContain(".");
        }
      });

      it("hat alle Texte, die die Seite anfragt", () => {
        for (const schluessel of [
          "title", "signedInAs", "allow", "deny", "errorTitle",
          "unknownClient", "badRedirect", "badResponseType", "pkceRequired", "noFamily",
        ] as const) {
          expect(messages.oauth[schluessel], `oauth.${schluessel} fehlt`).toBeTruthy();
        }
      });
    });
  }

  it("beschreibt in beiden Sprachen dieselben Rechte", () => {
    expect(Object.keys(de.oauth.scope)).toEqual(Object.keys(en.oauth.scope));
    expect(Object.keys(de.oauth)).toEqual(Object.keys(en.oauth));
  });
});
