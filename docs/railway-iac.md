# Railway-Konfiguration als Infrastructure as Code

Die Dienst-Einstellungen von `mise-en-place` auf Railway stehen in
[`.railway/railway.ts`](../.railway/railway.ts). Bis November 2026 lagen sie in
`railway.json` (Config as Code). Railway liest diese Dateien ab dem
**2026-12-01** nicht mehr, deshalb die Umstellung.

## Was die Datei festlegt

| Einstellung | Wert | Warum |
| --- | --- | --- |
| Builder | `DOCKERFILE`, `/Dockerfile` | Gebaut wird schon immer das Dockerfile. Im Dashboard stand `RAILPACK`, das hat nur die Dockerfile-Erkennung überstimmt. |
| Start | `npm start` | Führt `prisma migrate deploy` vor `next start` aus. Entspricht dem `CMD` im Dockerfile. |
| Healthcheck | `/api/health`, 30 s | wie vorher in `railway.json` |
| Restart-Policy | `ON_FAILURE`, 3 Versuche | wie vorher in `railway.json`. In der Datei steht nur `restartPolicyMaxRetries: 3`: `ON_FAILURE` ist Railways Standard und wird als `null` gespeichert, ausdrücklich gesetzt bliebe `plan` dauerhaft bei einer Änderung. |
| Region | `europe-west4-drams3a`, 1 Replik | unverändert |
| Variablen | nicht verwaltet (`managed: false`) | Werte bleiben im Dashboard bzw. in 1Password, nie im Repo. |

`export const partial = "mise-en-place"` sorgt dafür, dass dieses Repo nur
seinen eigenen Dienst anfasst. `companion` (Repo `sprachkurs`) und `Postgres`
im selben Railway-Projekt bleiben unberührt; ein `plan` aus diesem Repo zeigt
für sie nie Änderungen oder Löschungen.

## Wichtig: Die Datei wirkt nicht beim Deploy

Anders als `railway.json` liest Railway `.railway/` **nicht** beim Bauen. Der
automatische Deploy nach grüner CI auf `main` bleibt, nimmt aber die Werte, die
im Railway-Dienst gespeichert sind. Eine Änderung an `.railway/railway.ts` kommt
erst mit `railway config apply` bei Railway an.

Einen GitHub-Workflow, der das beim Merge automatisch macht, gibt es bewusst
nicht: Er bräuchte ein Railway-Token als Secret, und die CI dieses Repos kommt
ohne Secrets aus.

## Ablauf bei einer Änderung

Voraussetzung: Railway-CLI ab 5.71, angemeldet (`railway login`), Checkout mit
dem Projekt verknüpft:

```bash
railway link -p "Mise en Place" -e production -s mise-en-place
```

Das SDK-Paket `railway` ist eine devDependency, `npm ci` reicht. `npm run
typecheck` prüft die Datei mit.

1. `.railway/railway.ts` ändern, PR wie üblich.
2. Vorschau ansehen, nichts darf an `companion` oder `Postgres` hängen:

   ```bash
   railway config plan --verbose
   ```

3. Nach dem Merge (oder vorher, wenn die neuen Werte auch zum alten Code
   passen) einspielen:

   ```bash
   railway config apply
   ```

4. Kontrolle: `railway config plan` meldet `0 to change`.

Die aktuellen Werte bei Railway lassen sich jederzeit ansehen, ohne etwas zu
ändern:

```bash
railway config pull --json --variables=unmanaged
```

## Die Umstellung selbst (November 2026)

So lief die Migration, falls `companion` oder ein anderes Repo dasselbe braucht:

1. `railway config migrate --service mise-en-place --variables=unmanaged --show`
   erzeugt einen Entwurf. **Nicht ungeprüft übernehmen:** Der Entwurf kennt
   nur die Dashboard-Werte. Ihm fehlte die Restart-Policy, und er hätte
   `builder: "RAILPACK"` festgeschrieben, obwohl das Dockerfile gebaut wird.
2. Was wirklich läuft, steht im letzten Deployment (`serviceManifest`):

   ```bash
   railway deployment list --service mise-en-place --json
   ```

3. `.railway/railway.ts` von Hand nach diesen Werten geschrieben, die
   Restart-Policy unter `deploy: { restartPolicyType, restartPolicyMaxRetries }`
   (Schlüsselnamen aus den Typen des SDK-Pakets `railway`).
4. `railway.json` gelöscht, `railway` als devDependency, `.railway` in
   `.dockerignore`.
5. `railway config plan --verbose` zeigte nur Änderungen an `mise-en-place`:
   Builder, Healthcheck `/` → `/api/health`, 60 → 30 s, Restart-Policy,
   Startbefehl.
6. `railway config apply`. Danach meldete `plan` weiter `restartPolicyType (null → "ON_FAILURE")`, auch nach einem zweiten Apply. Railway speichert den Standardwert als `null`. Deshalb fiel `restartPolicyType` aus der Datei, und `plan` war leer. Das Deployment danach zeigt im `serviceManifest` weiter `ON_FAILURE` / 3.
7. Kontrolle: `railway status` im Checkout ohne `railway.json` zeigt keine
   Deprecation-Warnung mehr.

Zurück ginge es mit `railway config migrate undo` (stellt gespeicherte
Config-File-Pfade wieder her) und einer wiederhergestellten `railway.json`.
