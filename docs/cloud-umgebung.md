# Cloud-Umgebung für mise-en-place

So arbeitet und testet eine Cloud-Session (claude.ai/code) allein an diesem Repo.
Sie braucht kein einziges Secret: Die Tests laufen wie in der CI gegen eine
Wegwerf-Datenbank, externe Dienste sind gemockt oder abgefangen.

Im Repo liegen dafür `.claude/settings.json` (SessionStart-Hook) und
`scripts/cloud-session-start.sh`. Der Rest wird von Hand eingerichtet.

## 1. Umgebung auf claude.ai/code anlegen

**Netzwerk:** `Limited`. Scheitert der Download von Playwright oder Prisma, die
Hosts `cdn.playwright.dev` und `binaries.prisma.sh` freigeben, falls die
Oberfläche zusätzliche Domains anbietet, sonst `Full`. `Full` ist hier vertretbar,
solange in der Umgebung nur die Dummy-Werte unten stehen.

**Umgebungsvariablen** (dieselben Dummy-Werte wie in `.github/workflows/ci.yml`):

```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mise_test
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mise_test
AUTH_SECRET=ci-dummy-secret-not-for-production
NEXTAUTH_SECRET=ci-dummy-secret-not-for-production
NEXTAUTH_URL=http://localhost:3000
AUTH_TRUST_HOST=true
NEXT_TELEMETRY_DISABLED=1
```

`CI` nicht setzen: Damit würde Playwright `npm run start` statt `npm run dev`
nehmen und bräuchte vorher einen Build.

**Nie eintragen:** Railway-Token, die Produktions-Datenbank, einen GitHub-Token
oder echte API-Keys. Jeder Befehl in der Session kann diese Werte lesen.

**Setup-Skript** (läuft als root vor dem Start, das Ergebnis wird zwischengespeichert):

```bash
#!/bin/bash
npm install -g n && n 26
service postgresql start
su postgres -c "psql -c \"ALTER USER postgres PASSWORD 'postgres'\""
su postgres -c "createdb mise_test" || true
service postgresql stop
exit 0
```

Node 26 ist nötig, weil die Cloud von Haus aus Node 22 mitbringt, die CI aber 26 nutzt.

## 2. GitHub

- Die Claude GitHub App für dieses Repo freigeben. Ohne sie gibt es weder Auto-fix
  noch Auslöser durch Issues.
- *Settings → General → Automatically delete head branches* einschalten. Cloud-Sessions
  dürfen selbst keine Branches löschen.
- Optional: eine Routine mit GitHub-Event „Issue“ und Label-Filter (z. B. `cloud`)
  anlegen. Dann startet ein Label eine Session, und Auto-fix kümmert sich am PR um
  rote CI und Review-Kommentare.

## 3. Erster Lauf als Probe

Eine Session mit diesem Auftrag starten:

> Führe `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:integration`
> und `npm run test:e2e` aus und melde die Ergebnisse. Ändere nichts.

Prüfen: Die Hook-Ausgabe endet mit `Cloud-Umgebung bereit` und nennt Node 26. Steht dort
eine Warnung oder eine andere Node-Version, zuerst Setup-Skript und Netzwerkstufe ansehen.

## Grenzen

- **Merge bleibt draußen.** Ein Merge auf `main` deployt auf Railway und führt dort die
  Migrationen aus. Das Ruleset verlangt 0 Reviews, GitHub würde einen Merge aus der
  Session also nicht zwingend aufhalten. Die Regel steht in `AGENTS.md`.
- **Nur ein Repo pro Session.** Sessions mit mehreren Repos laden keine Repo-Hooks.
  Änderungen an `/api/agent/*` oder `createRecipeSchema` betreffen telefon-ai und bleiben
  als offene Frage im PR.
- **Echte Dienste fehlen.** Anthropic, R2 und Resend lassen sich dort nicht wirklich
  prüfen, ebenso wenig die Produktionsdaten.
