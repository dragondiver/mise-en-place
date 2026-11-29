#!/usr/bin/env bash
# iPhone-Screenshots aus Safari im iOS-Simulator (mise-en-place#264).
# Voraussetzung: Seed gelaufen und
#   npx tsx scripts/schaufenster/screenshots.ts --nur-server
# läuft in einem zweiten Terminal (Produktions-Build auf Port 3000, Fotos auf 3100).
# Aufruf im Repo-Wurzelverzeichnis: scripts/schaufenster/iphone.sh [Gerätename]
set -euo pipefail

GERAET="${1:-iPhone 17 Pro}"
BASIS="http://localhost:3000"
ZIEL="docs/projekt/bilder"
mkdir -p "$ZIEL"

xcrun simctl boot "$GERAET" 2>/dev/null || true   # läuft schon: kein Fehler

# Safari beim ersten Start abwarten: openurl scheitert, solange der Simulator hochfährt.
warte_auf_safari() {
  for _ in $(seq 1 30); do
    timeout 20 xcrun simctl openurl "$GERAET" "$1" 2>/dev/null && return 0
    sleep 5
  done
  echo "Simulator antwortet nicht." >&2; return 1
}

# Rezept-ID nach Titel (Titel, Sprache) über die API, mit Anmelde-Cookie in einer Datei.
rezept_id() {
  curl -fsS -b "$JAR" "$BASIS/api/recipes" | jq -r --arg t "$1" '.[] | select(.title == $t) | .id'
}

for sprache in de en; do
  if [ "$sprache" = de ]; then
    email="mara.lindner@schaufenster.example"; titel="Shakshuka mit Feta"
  else
    email="nora.marlowe@schaufenster.example"; titel="Shakshuka with feta"
  fi
  JAR="$(mktemp)"
  curl -fsS -c "$JAR" -o /dev/null "$BASIS/api/auth/test-signin?email=$email"
  id=$(rezept_id "$titel")
  rm -f "$JAR"

  # Anmelden im Simulator-Safari: setzt das Cookie dort.
  warte_auf_safari "$BASIS/api/auth/test-signin?email=$email"
  sleep 6
  for ansicht in "rezepte|/$sprache" "rezept|/$sprache/recipes/$id" "einkaufsliste|/$sprache/shopping"; do
    name="${ansicht%%|*}"; pfad="${ansicht#*|}"
    warte_auf_safari "$BASIS$pfad"
    sleep 7
    roh="$(mktemp -t ios).png"
    xcrun simctl io "$GERAET" screenshot "$roh" 2>/dev/null
    npx tsx scripts/schaufenster/webp.ts "$roh" "$ZIEL/ios-$name-$sprache.webp"
    rm -f "$roh"
    echo "$ZIEL/ios-$name-$sprache.webp"
  done
done
