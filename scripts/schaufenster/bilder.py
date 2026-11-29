# /// script
# requires-python = ">=3.11"
# dependencies = ["openai>=2", "pillow>=10"]
# ///
"""Rezeptfotos der Schaufenster-Familie über die OpenAI-Bild-API erzeugen (mise-en-place#264).

Alle Bilder teilen einen Look: gleiches Licht, gleicher Untergrund, von schräg oben,
natürliche Küchenfotografie, ohne Text und ohne Menschen. Die Rezepte in
rezepte.ts passen zu diesen Bildern (Feld `bild` = Dateiname ohne Endung).

Aufruf (im Repo-Wurzelverzeichnis):
    uv run scripts/schaufenster/bilder.py --probe
    uv run --env-file ../rundfunk/.env scripts/schaufenster/bilder.py
    uv run --env-file ../rundfunk/.env scripts/schaufenster/bilder.py --nur shakshuka

Ergebnis: scripts/schaufenster/bilder/<name>.jpg (1200 × 800, JPEG). Die fertigen Bilder
liegen im Git; Seed und Screenshots brauchen keinen API-Schlüssel.
Ein echter Lauf kostet Geld (zehn Bilder, Qualität medium).
"""

from __future__ import annotations

import argparse
import base64
import io
import os
import sys
from pathlib import Path

ORDNER = Path(__file__).resolve().parent / "bilder"
MODELL = "gpt-image-2.6-sunburst"
BREITE, HOEHE = 1200, 800
MAX_BYTES = 300_000

LOOK = (
    "Natural food photography of a home-cooked dish, shot from a 45-degree angle above. "
    "Soft daylight from a window on the left, a light oak wooden table with a pale "
    "off-white linen cloth, a few simple props in muted colors, shallow depth of field, "
    "realistic and appetizing, slightly imperfect homemade look. The same photo style "
    "for every picture in a series. No text, no letters, no logos, no packaging, "
    "no people, no hands."
)

GERICHTE: dict[str, str] = {
    "shakshuka": "Shakshuka in a black cast-iron pan: eggs poached in a spiced tomato and pepper sauce, sprinkled with parsley and crumbled feta, a slice of bread beside it.",
    "spaghetti-pomodoro": "Spaghetti with a fresh tomato sauce on a white plate, topped with basil leaves and grated parmesan, a fork twirled into the pasta.",
    "kuerbissuppe": "A bowl of creamy orange pumpkin soup with a swirl of cream, roasted pumpkin seeds and a few drops of pumpkin seed oil, a spoon and a slice of dark bread next to it.",
    "pfannkuchen": "A stack of fluffy pancakes with fresh blueberries on top, a little melting butter and maple syrup running down the side, on a ceramic plate.",
    "ofengemuese": "A baking tray of roasted oven vegetables: carrots, red onions, zucchini and peppers with golden edges, topped with crumbled feta and thyme.",
    "lachs-ofen": "Oven-baked salmon fillet with dill and lemon slices, served with small boiled potatoes and green beans on a plate.",
    "griechischer-salat": "Greek salad in a white bowl: tomato wedges, cucumber, red onion rings, black olives and a slab of feta with oregano and olive oil.",
    "pilzrisotto": "Creamy mushroom risotto in a shallow bowl, topped with sliced sauteed mushrooms, parsley and shaved parmesan.",
    "apfelkuchen": "A rustic apple cake with a golden crumble topping, one slice cut and served on a small plate, dusted with a little powdered sugar.",
    "kichererbsen-curry": "Chickpea and spinach curry in a ceramic bowl, served with basmati rice, a little coconut cream and fresh coriander on top.",
}


def prompt_fuer(name: str) -> str:
    return f"{LOOK} Subject: {GERICHTE[name]}"


def als_jpeg(png: bytes) -> bytes:
    """Auf 1200 × 800 zuschneiden und so komprimieren, dass die Datei unter MAX_BYTES bleibt."""
    from PIL import Image

    bild = Image.open(io.BytesIO(png)).convert("RGB")
    ziel = BREITE / HOEHE
    if bild.width / bild.height > ziel:
        neu = round(bild.height * ziel)
        links = (bild.width - neu) // 2
        bild = bild.crop((links, 0, links + neu, bild.height))
    else:
        neu = round(bild.width / ziel)
        oben = (bild.height - neu) // 2
        bild = bild.crop((0, oben, bild.width, oben + neu))
    bild = bild.resize((BREITE, HOEHE), Image.LANCZOS)
    for qualitaet in (85, 80, 75, 70, 65, 60):
        puffer = io.BytesIO()
        bild.save(puffer, format="JPEG", quality=qualitaet, optimize=True, progressive=True)
        if puffer.tell() <= MAX_BYTES:
            break
    return puffer.getvalue()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    p.add_argument("--probe", action="store_true", help="nichts erzeugen, nur Prompts zeigen")
    p.add_argument("--modell", default=MODELL)
    p.add_argument("--qualitaet", default="medium", choices=["low", "medium", "high"])
    p.add_argument("--nur", nargs="*", default=None, help="nur diese Bilder neu erzeugen")
    args = p.parse_args(argv)

    unbekannt = set(args.nur or []) - set(GERICHTE)
    if unbekannt:
        print(f"Unbekannte Bilder: {', '.join(sorted(unbekannt))}", file=sys.stderr)
        return 2
    auswahl = [n for n in GERICHTE if args.nur is None or n in args.nur]

    if args.probe:
        print(f"Modell {args.modell}, Qualität {args.qualitaet}, {len(auswahl)} Bilder -> {ORDNER}")
        for name in auswahl:
            print(f"- {name}.jpg\n  {prompt_fuer(name)}")
        return 0

    if not os.environ.get("OPENAI_API_KEY"):
        print(
            "OPENAI_API_KEY fehlt, z. B.: "
            "uv run --env-file ../rundfunk/.env scripts/schaufenster/bilder.py",
            file=sys.stderr,
        )
        return 2

    from openai import OpenAI

    client = OpenAI()
    ORDNER.mkdir(parents=True, exist_ok=True)
    for name in auswahl:
        print(f"erzeuge {name} …", flush=True)
        antwort = client.images.generate(
            model=args.modell,
            prompt=prompt_fuer(name),
            size="1536x1024",
            quality=args.qualitaet,
            output_format="png",
        )
        jpg = als_jpeg(base64.b64decode(antwort.data[0].b64_json))
        (ORDNER / f"{name}.jpg").write_bytes(jpg)
        print(f"  {len(jpg) // 1024} KB")
    print(f"fertig: {ORDNER}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
