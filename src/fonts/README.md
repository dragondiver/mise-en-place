# Schriften

Selbst gehostet statt über `next/font/google`. Grund: `next/font/google` lädt
die Dateien **zur Build-Zeit** von `fonts.gstatic.com`. Antwortet Google dort
mit einem Fehler, schlägt der Build fehl — in CI wie beim Railway-Deploy, das
`npm run build` im Dockerfile ausführt. Genau das ist am 16.08.2026 passiert
(HTTP 404 auf die DM-Sans-Dateien), und es hat einen CI-Lauf rot gefärbt.

Die beiden ersten Dateien sind der **Latin-Subset**, wie ihn die vorherige Konfiguration
über `subsets: ["latin"]` angefordert hat:

| Datei | Schrift | Schnitt |
|---|---|---|
| `DMSans-Variable-latin.woff2` | DM Sans v17 | variabel, Achse `wght` 400–700 |
| `TenorSans-Regular-latin.woff2` | Tenor Sans v21 | 400 |
| `HankenGrotesk-Variable.woff2` | Hanken Grotesk | variabel, Achse `wght` 100–900 (Koch-Ansicht `/kd`), Datei aus dem Entwurf in kuechen-display |

Alle drei stehen unter der SIL Open Font License 1.1; der Lizenztext liegt je
Schrift daneben (`*-OFL.txt`). Die OFL verlangt, dass er beim Weitergeben der
Dateien mitgeliefert wird — deshalb liegen sie hier und nicht nur als Verweis.

## Aktualisieren

Die Dateien altern langsam und müssen nicht gepflegt werden. Wer sie doch
erneuern will, holt die URL des Latin-Blocks aus der Google-CSS-API und lädt
die Datei daraus — mit Browser-User-Agent, sonst liefert Google TTF statt WOFF2:

```bash
curl -sS -A "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" \
  "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400..700&display=swap"
```

Der gesuchte `@font-face`-Block ist der mit `unicode-range: U+0000-00FF, …`.
