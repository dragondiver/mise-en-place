#!/usr/bin/env bash
# iPhone-Screenshots aus Safari im iOS-Simulator (mise-en-place#264).
# Voraussetzung: Seed gelaufen und
#   npx tsx scripts/schaufenster/screenshots.ts --nur-server
# läuft in einem zweiten Terminal (Produktions-Build auf Port 3000, Fotos auf 3100).
# Aufruf im Repo-Wurzelverzeichnis: scripts/schaufenster/iphone.sh [Gerätename]
set -euo pipefail

GERAET="${1:-iPhone 17 Pro}"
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
  # Je Sprache ein eigener Hostname: Safari hält Cookies je Host, so bleibt die deutsche Anmeldung
  # (localhost) von der englischen (127.0.0.1) getrennt und nichts wird versehentlich wiederverwendet.
  if [ "$sprache" = de ]; then
    BASIS="http://localhost:3000"
    email="mara.lindner@schaufenster.example"; titel="Shakshuka mit Feta"
  else
    BASIS="http://127.0.0.1:3000"
    email="nora.marlowe@schaufenster.example"; titel="Shakshuka with feta"
  fi
  JAR="$(mktemp)"
  curl -fsS -c "$JAR" -o /dev/null "$BASIS/api/auth/test-signin?email=$email"
  id=$(rezept_id "$titel")
  rm -f "$JAR"

  # Anmelden im Simulator-Safari: setzt das Cookie dort.
  warte_auf_safari "$BASIS/api/auth/test-signin?email=$email"
  sleep 6
  # Name|Pfad|Mindestgröße der fertigen Datei in Bytes. Eine leere Seite oder ein Ladekreisel bleibt darunter
  # (leer 13 KB, Ladekreisel 42 KB; fertig: Liste 270 KB, Rezept 250 KB, Einkaufsliste 70 KB).
  for ansicht in "rezepte|/$sprache|150000" "rezept|/$sprache/recipes/$id|150000" "einkaufsliste|/$sprache/shopping|55000"; do
    name="${ansicht%%|*}"; rest="${ansicht#*|}"; pfad="${rest%%|*}"; mindest="${rest##*|}"
    warte_auf_safari "$BASIS$pfad"
    # Beim ersten Aufruf ist die Seite nach 7 s manchmal noch leer (kaltes Safari): eine leere
    # oder halb geladene Aufnahme bleibt unter der Mindestgröße. Dann länger warten und neu aufnehmen.
    for versuch in 1 2 3 4; do
      sleep $((versuch == 1 ? 7 : 8))
      roh="$(mktemp -t ios).png"
      xcrun simctl io "$GERAET" screenshot "$roh" 2>/dev/null
      npx tsx scripts/schaufenster/webp.ts "$roh" "$ZIEL/ios-$name-$sprache.webp"
      rm -f "$roh"
      [ "$(stat -f %z "$ZIEL/ios-$name-$sprache.webp")" -gt "$mindest" ] && break
      echo "  Aufnahme leer oder halb geladen, Versuch $versuch" >&2
    done
    if [ "$(stat -f %z "$ZIEL/ios-$name-$sprache.webp")" -le "$mindest" ]; then
      echo "ios-$name-$sprache.webp bleibt leer. Abbruch." >&2; exit 1
    fi
    echo "$ZIEL/ios-$name-$sprache.webp"
  done
done
