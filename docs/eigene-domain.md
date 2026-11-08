# Eigene Domain: mise-en-place.fhuber.com

Die App läuft unter zwei Adressen gleichzeitig:

- https://mise-en-place.fhuber.com (neu, ab jetzt die Adresse für alle)
- https://mise-en-place-production.up.railway.app (alt, bleibt dauerhaft an)

Die alte Adresse bleibt, weil eine Web-App auf dem iPhone-Homescreen fest an
ihre Adresse gebunden ist. Wer die App dort abgelegt hat, kann sie so weiter
benutzen, ohne etwas neu einzurichten. Auch der Claude-Connector (MCP) und
`KITELEFON_MISE_EN_PLACE_URL` im KI-Telefon zeigen noch auf die alte Adresse.

## Warum NEXTAUTH_URL in Produktion nicht gesetzt ist

next-auth schreibt jede Anfrage auf `AUTH_URL` bzw. `NEXTAUTH_URL` um, wenn
eine davon gesetzt ist (`node_modules/next-auth/lib/env.js`, `reqWithEnvURL`).
Mit gesetzter Variable würde eine Google-Anmeldung über die neue Adresse auf
der alten enden. Ohne sie nimmt next-auth die Adresse aus den
Forwarded-Headern von Railway. Dafür muss `AUTH_TRUST_HOST=true` gesetzt sein.

Links in Mails (Familien-Einladung) nehmen `APP_URL`.

`MCP_ISSUER_URL` bleibt auf der alten Adresse, solange der Connector in
claude.ai dort registriert ist. Der Issuer muss zu der Adresse passen, an die
claude.ai die Anfrage schickt.

## Einrichtung

1. Railway, Service `mise-en-place`: *Settings → Networking → Custom Domain*
   `mise-en-place.fhuber.com`, Port wie bei der Railway-Domain. Railway zeigt
   einen CNAME und einen TXT-Eintrag an.
   Geprüft: die Domain steht in `railway domain list -s mise-en-place`.
2. IONOS, Domain fhuber.com, *DNS*: beide Einträge genau so anlegen. Den
   bestehenden Eintrag für die Subdomain vorher löschen, falls IONOS einen
   angelegt hat. MX- und TXT-Einträge der Hauptdomain nicht anfassen (Mail
   bei Apple).
   Geprüft: `dig +short mise-en-place.fhuber.com CNAME` zeigt das Railway-Ziel,
   in Railway steht die Domain nach ein paar Minuten auf aktiv mit Zertifikat.
3. Google Cloud Console, OAuth-Client der App, *Autorisierte Weiterleitungs-URIs*:
   `https://mise-en-place.fhuber.com/api/auth/callback/google` hinzufügen.
   Die alte URI bleibt drin.
4. Railway-Variablen: `APP_URL=https://mise-en-place.fhuber.com` setzen,
   `NEXTAUTH_URL` löschen. `AUTH_TRUST_HOST=true` muss bleiben.
5. Testen, auf beiden Adressen: Anmeldung mit Google, Anmeldung mit Mail-Code,
   ein Rezept öffnen. Danach eine Familien-Einladung an sich selbst und prüfen,
   dass der Link auf die neue Adresse zeigt.

Rückweg: `NEXTAUTH_URL` wieder auf die alte Adresse setzen. Die Domain kann
dranbleiben.

## Später, wenn es passt

- Homescreen-Icon auf dem iPhone einmal neu anlegen: neue Adresse in Safari
  öffnen, Teilen → Zum Home-Bildschirm, altes Icon löschen. Anmeldung danach
  einmal neu, weil Cookies an der Adresse hängen.
- iOS-Kurzbefehl zum Teilen (docs/ios-teilen.md) auf die neue Adresse ändern.
- KI-Telefon: `KITELEFON_MISE_EN_PLACE_URL` in 1Password umstellen.
- Claude-Connector neu verbinden und dann `MCP_ISSUER_URL` umstellen.
