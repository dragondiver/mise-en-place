#!/bin/bash
# SessionStart-Hook fuer Cloud-Sessions (claude.ai/code): bringt Postgres,
# Abhaengigkeiten, Migrationen und den Playwright-Browser in Gang, damit die
# volle Testsuite laeuft. Auf dem Mac tut das Skript nichts.
# Anleitung: docs/cloud-umgebung.md
set -euo pipefail

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}"

# Laufende Prozesse ueberleben den Snapshot der Umgebung nicht, also bei jedem Start.
service postgresql start
for _ in $(seq 1 30); do
  pg_isready -q -h localhost && break
  sleep 1
done
pg_isready -q -h localhost || { echo "FEHLER: Postgres antwortet nicht." >&2; exit 1; }

# npm legt diese Datei bei jeder Installation neu an: ist sie neuer als das
# Lockfile, passt node_modules, und ein Resume spart sich den Lauf.
if [ ! node_modules/.package-lock.json -nt package-lock.json ]; then
  npm ci
fi

# Nur gegen die Wegwerf-Datenbank migrieren. Steht in der Umgebung versehentlich
# eine andere Adresse, bleibt sie unangetastet.
case "${DATABASE_URL:-}" in
  *@localhost:5432/mise_test) npx prisma migrate deploy ;;
  *) echo "WARNUNG: DATABASE_URL zeigt nicht auf localhost/mise_test, Migrationen uebersprungen." >&2 ;;
esac

# Ohne Browser laufen Lint, Unit- und Integrationstests trotzdem.
npx playwright install chromium ||
  echo "WARNUNG: Playwright-Browser nicht geladen, E2E geht nicht. Netzwerkstufe pruefen." >&2

node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" = "26" ] ||
  echo "WARNUNG: Node $node_major statt 26 (CI nutzt 26). Setup-Skript der Umgebung pruefen." >&2

echo "Cloud-Umgebung bereit: Node $(node -v), Postgres auf localhost:5432/mise_test."
