/**
 * Timer aus dem Schritttext (kuechen-display#49, mise-en-place#347). Reine Logik, kein React.
 *
 * Die Seite erkennt Zeiten im Schritttext per Regex (kein Modell) und bietet pro Zeit einen Knopf an.
 * Gestellt wird per window.postMessage an die eigene Seite; die Rückweg-Erweiterung des Küchen-Displays
 * prüft den Auftrag und gibt ihn an den Küchen-Dienst weiter. Das Protokoll steht in
 * kuechen-display/docs/kiosk-und-gesten.md, Abschnitt „Timer (#49)“.
 */

export const KD_TIMER_QUELLE = "kd-seite";
export const KD_RUECKWEG_QUELLE = "kd-rueckweg";
/** Grenzen des Küchen-Dienstes: 1 s bis 24 h, Name höchstens 40 Zeichen. */
export const KD_TIMER_MAX_S = 86400;
export const KD_TIMER_NAME_MAX = 40;

export type ErkannteZeit = {
  /** Dauer in Sekunden; bei einer Spanne der obere Wert. */
  sekunden: number;
  /** Fundstelle im Text, wie geschrieben ("15–20 Min."). */
  text: string;
};

const NUM = "(?:\\d*½|\\d+(?:[.,]\\d+)?)";
const UNIT = "(?:sekunden?|sek\\.?|minuten?|min\\.?|stunden?|std\\.?|h)";
// Ränder per Lookaround: "Minuten" ja, "Minute3" und "Minimal" nein; "h" nur allein ("1 h", nicht "1 hell").
const VOR = "(?<![\\p{L}\\d.,½])";
const NACH = "(?![\\p{L}\\d])";
const SPANNE = `(?:\\s*(?:[–—-]|bis)\\s*(${NUM}))?`;
// "1 Stunde 30 Minuten", "2 Min. 30 Sek.", "2 Minuten und 30 Sekunden": ein zweiter Teil gehört dazu, wenn
// er die nächstkleinere Einheit trägt (Stunde + Minuten, Minuten + Sekunden); sonst zählt er für sich.
const REST = `(?:\\s*(?:und\\s+)?(\\d+)\\s*(minuten?|min\\.?|sekunden?|sek\\.?)${NACH})?`;
const MUSTER = new RegExp(`${VOR}(${NUM})${SPANNE}\\s*(${UNIT})${NACH}${REST}`, "giu");
const HALBE = new RegExp(`${VOR}(?:eine\\s+)?halbe\\s+(stunde)${NACH}`, "giu");

function zahl(s: string): number {
  if (s.endsWith("½")) return (s.length > 1 ? Number(s.slice(0, -1)) : 0) + 0.5;
  return Number(s.replace(",", "."));
}

function proEinheit(einheit: string): number {
  const e = einheit.toLowerCase();
  if (e.startsWith("s")) return e.startsWith("sek") ? 1 : 3600; // "std." beginnt mit "s"
  if (e.startsWith("m")) return 60;
  return 3600; // stunde, h
}

/**
 * Alle Zeiten im Text in der Reihenfolge des Auftretens. Eine Spanne ("15–20 Minuten", "15 bis 20 Min.")
 * zählt mit dem oberen Wert. Dieselbe Dauer zweimal im Text ergibt nur einen Eintrag. Alles unter einer
 * Sekunde und über 24 Stunden fällt weg.
 */
export function findeZeiten(text: string): ErkannteZeit[] {
  return findeZeitenPos(text).map(({ sekunden, text: t }) => ({ sekunden, text: t }));
}

/** Wie `findeZeiten`, mit der Stelle (UTF-16-Index) im Text; für die Namensfindung. */
export function findeZeitenPos(text: string): Array<ErkannteZeit & { pos: number }> {
  const funde: (ErkannteZeit & { pos: number })[] = [];
  for (const m of text.matchAll(MUSTER)) {
    const [gesamt, von, bis, einheit, restZahl, restEinheit] = m;
    const wert = zahl(bis ?? von);
    let sekunden = wert * proEinheit(einheit);
    const pos = m.index ?? 0;
    if (restZahl && restEinheit) {
      const rest = Number(restZahl) * proEinheit(restEinheit);
      const passt = bis === undefined && proEinheit(einheit) === (restEinheit.toLowerCase().startsWith("m") ? 3600 : 60);
      if (passt) sekunden += rest;
      else funde.push({ sekunden: Math.round(rest), text: gesamt, pos: pos + gesamt.length - 1 });
    }
    funde.push({ sekunden: Math.round(sekunden), text: gesamt, pos });
  }
  for (const m of text.matchAll(HALBE)) {
    const pos = m.index ?? 0;
    // Nicht, wenn die Stelle schon als Zahl erkannt wurde.
    if (!funde.some((f) => pos < f.pos + f.text.length && f.pos < pos + m[0].length)) {
      funde.push({ sekunden: 1800, text: m[0], pos });
    }
  }
  funde.sort((a, b) => a.pos - b.pos);
  const gesehen = new Set<number>();
  const aus: Array<ErkannteZeit & { pos: number }> = [];
  for (const f of funde) {
    if (f.sekunden < 1 || f.sekunden > KD_TIMER_MAX_S || gesehen.has(f.sekunden)) continue;
    gesehen.add(f.sekunden);
    aus.push({ sekunden: f.sekunden, text: f.text, pos: f.pos });
  }
  return aus;
}

/** "18 min", "1 h", "1 h 30 min", "45 s", "1 min 30 s": kurz, für den Knopf. */
export function dauerKurz(sekunden: number): string {
  const h = Math.floor(sekunden / 3600);
  const min = Math.floor((sekunden % 3600) / 60);
  const s = sekunden % 60;
  return [h ? `${h} h` : "", min ? `${min} min` : "", s ? `${s} s` : ""].filter(Boolean).join(" ");
}

// --- Namen --------------------------------------------------------------------------------------------------
// Der Name sagt, worum es im Schritt geht ("Nudeln"), nicht wo er steht. Er erscheint in der Timer-Liste des
// Küchen-Displays und wird vom Assistenten vorgelesen. Der Küchen-Dienst führt Timer nach Namen und ersetzt
// einen laufenden gleichen Namens (Groß-/Kleinschreibung egal); deshalb vergibt die Seite nur freie Namen
// (`freierTimerName`) und erkennt "ihren" Timer an der `id`, nicht am Namen.

/** Richtwert für den Namen; harte Grenze bleibt KD_TIMER_NAME_MAX. */
export const KD_TIMER_NAME_ZIEL = 24;
/** Ein einzelnes Wort, das länger ist als das Ziel, bleibt ganz, bis hierhin. */
const EIN_WORT_MAX = 32;
const FALLBACK_NAME = "Timer";

/** Leerraum zu einem Leerzeichen: Küchen-Dienst und Bridge tun es auch, sonst passt der Name nie zum laufenden Timer. */
function glatt(t: string | undefined | null): string {
  return t ? t.split(/\s+/).join(" ").trim() : "";
}

/** Höchstens `n` UTF-16-Einheiten, ohne ein Surrogatpaar zu zerreißen. */
function schneide(t: string, n: number): string {
  let aus = "";
  for (const z of t) {
    if (aus.length + z.length > n) break;
    aus += z;
  }
  return aus;
}

// Wörter, mit denen ein gekürzter Name nicht enden soll ("Tagliatelle mit").
const FUELLWOERTER = new Set(
  "mit und oder in im an am auf aus der die das dem den des ein eine einer von vom zu zur zum für nach bei ohne à a al alla con de du la le with and of the on".split(" "),
);

function ohneEndFuellwoerter(woerter: string[]): string[] {
  const w = [...woerter];
  while (w.length > 1 && FUELLWOERTER.has(w[w.length - 1].toLowerCase())) w.pop();
  return w;
}

// Endungen von Eigenschaftswörtern ("Cremige", "Ungarisches", "Ganzes"): ein Name soll nicht darauf enden.
const ADJEKTIV = /(?:ig|isch|lich|bar|sam|los|voll|ganz|klein|groß|frisch|einfach|schnell|fein|knusprig|gefüllt|gebacken|gerührt|gebraten|gekocht)(?:e|er|es|en|em)?$/iu;
/** Obergrenze, wenn ein Eigenschaftswort am Ende noch sein Hauptwort braucht. */
const ADJEKTIV_MAX = 32;

/** Ein einzelnes Wort bis EIN_WORT_MAX ganz; ein längeres an einem Bindestrich gekürzt, sonst hart. */
function langesWort(wort: string): string {
  if ([...wort].length <= EIN_WORT_MAX) return wort;
  const teile = wort.split("-");
  let aus = teile[0];
  if ([...aus].length > EIN_WORT_MAX) return schneide(wort, EIN_WORT_MAX);
  for (const t of teile.slice(1)) {
    if ([...`${aus}-${t}`].length > EIN_WORT_MAX) break;
    aus = `${aus}-${t}`;
  }
  return aus;
}

/** Kürzt an einer Wortgrenze auf höchstens `ziel` Zeichen, ohne Auslassungspunkte und ohne Eigenschaftswort am Ende. */
function kuerzeAmWort(text: string, ziel: number): string {
  const t = glatt(text);
  if (t.length <= ziel) return t;
  const woerter = t.split(" ");
  const passt: string[] = [];
  for (const w of woerter) {
    if ([...passt, w].join(" ").length > ziel) break;
    passt.push(w);
  }
  if (passt.length === 0) return langesWort(woerter[0]);
  let aus = ohneEndFuellwoerter(passt);
  // Bleibt nur ein Wort übrig und das nächste ist kein Füllwort, war es ein vorangestelltes Eigenschaftswort
  // ("Warmer Kürbis-Salat"): weg damit, das Hauptwort bleibt.
  if (aus.length === 1 && woerter.length > 1 && !FUELLWOERTER.has(woerter[1].toLowerCase())) {
    return kuerzeAmWort(woerter.slice(1).join(" "), ziel);
  }
  // Endet der Name auf ein Eigenschaftswort, kommt das nächste Wort dazu, soweit es noch passt.
  while (aus.length < woerter.length && ADJEKTIV.test(aus[aus.length - 1])) {
    const mehr = [...woerter.slice(0, aus.length + 1)];
    if (mehr.join(" ").length > ADJEKTIV_MAX) break;
    aus = mehr;
  }
  return aus.join(" ");
}

const MENGE = /^[\d½][\d.,/½–-]*\s*(?:kg|mg|g|ml|cl|dl|l|el|tl|stk\.?|stück|prisen?|bund|dosen?|pck\.?|pkg\.?|packung(?:en)?|zweig(?:e|en|lein)?|stiel(?:e|en)?|stängeln?|stengel|sprigs?|stems?)?\s+(?=\p{L})/iu;

/** Zutatenname kurz: ohne Klammern, ohne Zusatz nach dem Komma, ohne Menge davor. "Tagliatelle (frisch)" wird "Tagliatelle". */
export function zutatKurz(name: string): string {
  let t = glatt(name).replace(/\([^)]*\)?/g, " ");
  t = glatt(t.split(/[,;:]| – | - /)[0]);
  t = t.replace(MENGE, "");
  return glatt(t);
}

/** Rezeptname kurz: erster Teil vor Komma, Doppelpunkt, Strich oder Klammer, an einer Wortgrenze gekürzt, ohne "…". */
export function rezeptKurz(titel: string | undefined): string {
  const t = glatt(titel);
  if (!t) return "";
  const kopf = glatt(t.split(/[,;:(|]| – | — | - /)[0]) || t;
  // "Hirschgulasch Rezept": das Wort "Rezept" am Ende sagt nichts.
  const woerter = kopf.split(" ");
  while (woerter.length > 1 && /^(?:rezept|rezepte|rezeptidee)$/i.test(woerter[woerter.length - 1])) woerter.pop();
  return kuerzeAmWort(woerter.join(" "), KD_TIMER_NAME_ZIEL);
}

const ABKUERZUNGEN = new Set(["min", "sek", "std", "ca", "bzw", "evtl", "ggf", "etc", "inkl", "max", "vgl", "z", "b", "d", "h", "u", "s"]);
const SATZ_ENDE = /[.!?](?=\s)|[;\n]/gu;
const TEIL_ENDE = /(?<!\d),|,(?!\d)|;|\s(?:und|dann|danach|anschließend|währenddessen|sowie)\s/giu;

/** Grenzen [von, bis) des Satzes um die Zeit. Punkt nach einer Abkürzung ("Min.", "ca.") beendet keinen Satz. */
function satzUm(text: string, von: number, bis: number): [number, number] {
  let start = 0;
  let ende = text.length;
  for (const m of text.matchAll(SATZ_ENDE)) {
    const i = m.index ?? 0;
    if (i >= von && i < bis) continue; // innerhalb der Zeit ("Min.")
    if (m[0] === ".") {
      const wort = /([\p{L}]+)$/u.exec(text.slice(0, i))?.[1]?.toLowerCase();
      if (wort && ABKUERZUNGEN.has(wort)) continue;
    }
    if (i < von) start = i + 1;
    else {
      ende = i;
      break;
    }
  }
  return [start, ende];
}

/** Alle Teilsätze (Komma, "und", "dann" ...) des Satzes; die Zeit selbst ("1 Stunde und 30 Minuten") trennt nicht. */
function teileVon(text: string, satz: [number, number], von: number, bis: number): Array<[number, number]> {
  const aus: Array<[number, number]> = [];
  let start = satz[0];
  for (const m of text.slice(satz[0], satz[1]).matchAll(TEIL_ENDE)) {
    const i = satz[0] + (m.index ?? 0);
    const j = i + m[0].length;
    if (i < bis && j > von) continue;
    aus.push([start, i]);
    start = j;
  }
  aus.push([start, satz[1]]);
  return aus;
}

// Zutaten, die nie den Namen geben: Fette, Salz, Gewürze, Kräuter, Zucker, Mehl, Hefe, Mark, Wasser, Brühe, Wein,
// Essig und ähnliche Helfer. Ein Timer "Salz" oder "Olivenöl" sagt nicht, worum es im Schritt geht. Geprüft wird
// das letzte Wort des Zutatennamens (kleingeschrieben): endet es auf eines der ENDEN oder beginnt es mit einem der
// ANFAENGE, ist die Zutat ein Helfer. Eine Zutat fehlt hier lieber, als dass ein Helfer den Namen bekommt, denn
// der Rückfall ist der Rezeptname.
const HELFER_ENDEN = [
  "öl", "salz", "pfeffer", "mehl", "hefe", "wasser", "brühe", "fond", "wein", "essig", "zucker", "butter",
  "schmalz", "ghee", "senf", "sauce", "soße", "gewürz", "pulver", "flocken", "mark", "paste", "saft", "abrieb",
  "kräuter", "bouillon", "stärke", "sirup", "honig", "likör", "schale",
];
const HELFER_ANFAENGE = [
  "knoblauch", "ingwer", "thymian", "rosmarin", "petersilie", "basilikum", "oregano", "koriander", "dill",
  "lorbeer", "nelke", "gewürznelke", "sternanis", "zimt", "muskat", "kurkuma", "kreuzkümmel", "kümmel", "garam",
  "sumach", "harissa", "dukkah", "tahin", "sesam", "vanille", "backpulver", "natron", "chili", "cayenne", "salbei",
  "minze", "majoran", "zitron", "limette", "cognac", "rum", "riesling", "brandy", "worcester", "biber", "curry",
  "schnittlauch", "estragon", "kerbel", "bohnenkraut", "wacholder", "piment", "safran", "kardamom", "anis",
];
// Wörter, die vor dem eigentlichen Zutatennamen stehen können und im Text meist wegfallen ("Babyspinat" -> "Spinat").
const VORSILBEN = ["baby", "blatt", "kirsch", "cherry", "cocktail", "bio", "tk", "rispen", "stangen", "weiß", "schwarz", "rot", "grün", "braun", "gelb"];
// Teile, die an den Namen hängen und im Text weggelassen werden ("Lachsfilets" -> "Lachs").
const NACHSILBEN = [
  "filets", "filet", "keulen", "keule", "brüste", "brust", "schenkel", "scheiben", "scheibe", "würfel", "stücke",
  "stück", "schoten", "schote", "zehen", "zehe", "blätter", "blatt", "köpfe", "kopf", "stangen", "stange",
];
// Endungen, mit denen ein Wort im Text noch zum Zutatennamen gehört: Zwiebel/Zwiebeln, Karotte/Karotten, Ei/Eier.
const BEUGUNG = "(?:n|en|e|er|ern|nen)?";

function istHelfer(wort: string): boolean {
  const w = wort.toLocaleLowerCase();
  return HELFER_ENDEN.some((e) => w.endsWith(e)) || HELFER_ANFAENGE.some((a) => w.startsWith(a)) || w === "rum";
}

/** Zutatenname in die Wörter, die im Text stehen können: Alternativen ("A oder B"), letztes Wort, Stamm. Helfer fallen weg. */
function begriffe(roh: string): string[] {
  const aus = new Set<string>();
  const t = zutatKurz(roh);
  for (const teil of t.split(/\s+(?:oder|bzw\.?|und\/oder)\s+|\s*\/\s*/i)) {
    // Alles ab "mit", "in", "zum" ... gehört nicht zum Namen ("Hühnerkeulen mit Knochen").
    const woerter = glatt(teil.split(/\s+(?:mit|in|im|zum|zur|für|aus|ohne|vom|von|auf)\s+/i)[0]).split(" ").filter(Boolean);
    if (woerter.length === 0) continue;
    const kopf = woerter[woerter.length - 1];
    if (kopf.endsWith("-") || [...kopf].length < 2 || istHelfer(kopf)) continue;
    const kandidaten = new Set<string>([woerter.join(" "), kopf]);
    // "Alb-Linsen" -> "Linsen"
    const nachBindestrich = kopf.split("-").at(-1) ?? "";
    kandidaten.add(nachBindestrich);
    for (const wort of [kopf, nachBindestrich]) {
      const klein = wort.toLocaleLowerCase();
      for (const s of NACHSILBEN) {
        if (klein.endsWith(s) && klein.length - s.length >= 4) kandidaten.add(wort.slice(0, wort.length - s.length));
      }
      for (const v of VORSILBEN) {
        if (klein.startsWith(v) && klein.length - v.length >= 4) kandidaten.add(wort.slice(v.length));
      }
    }
    // Mehrzahl im Namen, Einzahl im Text ("Zwiebeln" -> "Zwiebel", "Eier" -> "Ei").
    for (const k of [...kandidaten]) {
      if (k.endsWith("n") && [...k].length - 1 >= 4) kandidaten.add(k.slice(0, -1));
      if (k.endsWith("er") && [...k].length - 2 >= 2) kandidaten.add(k.slice(0, -2));
    }
    for (const k of kandidaten) {
      // Kurze Wörter nur, wenn sie der ganze Name sind ("Ei"); als letztes Wort mindestens 4 Buchstaben.
      if ([...k].length >= 4 || k === woerter.join(" ")) aus.add(k);
    }
  }
  return [...aus].filter((k) => [...k].length >= 2 && !istHelfer(k.split(" ").at(-1) ?? k));
}

/** Stellen, an denen `begriff` im Text steht: am Anfang eine Wortgrenze, am Ende höchstens eine Beugungsendung. */
function treffer(text: string, begriff: string): Array<{ pos: number; ende: number }> {
  const maskiert = begriff.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${maskiert}${BEUGUNG}(?![\\p{L}\\p{N}])`, "giu");
  return [...text.matchAll(re)].map((m) => ({ pos: m.index ?? 0, ende: (m.index ?? 0) + begriff.length }));
}

/** Was die Namenssuche braucht. */
export type NamensEingabe = {
  /** Ganzer Schritttext. */
  text: string;
  /** Die Zeit, für die der Timer gestellt wird: Stelle und Wortlaut, wie `findeZeitenPos` sie liefert. */
  zeit: { pos: number; text: string };
  /** Zutatennamen des Reiters, in Rezeptreihenfolge. */
  zutaten: string[];
  /** Gespeicherte Zuordnung des Schritts (Indizes in `zutaten`); null/leer = nur der Namensvergleich. */
  zugeordnet?: number[] | null;
  rezept?: string;
};

export type KurzerName = { name: string; quelle: "zutat" | "rezept" };

function grossBeginn(t: string): string {
  const z = [...t];
  return z.length ? z[0].toLocaleUpperCase() + z.slice(1).join("") : t;
}

/**
 * Kurzer Name für den Timer. Im Deutschen steht das Essen meist als erstes Nomen im Teilsatz, also gilt die
 * erste Zutat im Teilsatz mit der Zeit (Komma, "und", "dann" trennen); sonst die erste im ganzen Satz. Gewürze,
 * Fette, Wasser und ähnliche Helfer (siehe HELFER_*) zählen nie, und ein Zutatenname muss als ganzes Wort im Text
 * stehen (nur Beugungsendungen dahinter; "Salz" steht nicht in "Salzwasser"). Zutatennamen aus echten Rezepten sind
 * unordentlich ("festkochende Kartoffeln (Drillinge)", "Weißbrot oder Ciabatta", "Lachsfilets"); darum zählen auch
 * die Alternativen, das letzte Wort und der Stamm ("Lachs"). Findet sich nichts, ist es der gekürzte Rezeptname,
 * zuletzt "Timer". Einen Zahlenzusatz bei doppeltem Namen gibt erst `freierTimerName`.
 */
export function timerKurzname(e: NamensEingabe): KurzerName {
  const von = e.zeit.pos;
  const bis = von + e.zeit.text.length;
  const satz = satzUm(e.text, von, bis);
  const teile = teileVon(e.text, satz, von, bis);
  const meins = Math.max(0, teile.findIndex(([x, y]) => x <= von && bis <= y));

  const alle: Array<{ index: number; begriff: string }> = [];
  e.zutaten.forEach((roh, index) => {
    for (const begriff of begriffe(roh)) alle.push({ index, begriff });
  });
  const erlaubt = e.zugeordnet && e.zugeordnet.length > 0 ? new Set(e.zugeordnet) : null;

  /** Die erste Zutat im Bereich (das Essen steht im Deutschen meist als erstes Nomen). */
  const erste = (bereich: [number, number]): string | null => {
    const stueck = e.text.slice(bereich[0], bereich[1]);
    const funde: Array<{ pos: number; index: number; begriff: string }> = [];
    for (const a of alle) for (const t of treffer(stueck, a.begriff)) funde.push({ pos: t.pos, index: a.index, begriff: a.begriff });
    const pool = erlaubt && funde.some((f) => erlaubt.has(f.index)) ? funde.filter((f) => erlaubt.has(f.index)) : funde;
    pool.sort((a, b) => a.pos - b.pos || b.begriff.length - a.begriff.length);
    return pool[0]?.begriff ?? null;
  };

  // 1. Zutat im Teilsatz mit der Zeit. Die Zeit selbst ("15 Minuten") ist kein Zutatenname und steht nicht im Weg:
  //    sie enthält keinen Zutatennamen.
  let zutat = erste(teile[meins]);
  // 2. Sonst eine Zutat in einem Teilsatz davor ("Spinat dazugeben und 5 Minuten zusammenfallen lassen"), aber nur,
  //    wenn der Teilsatz mit der Zeit kein eigenes Nomen hat ("... und den Eintopf 15 Minuten köcheln"): dann geht
  //    es um etwas anderes. Zutaten hinter der Zeit in einem anderen Teilsatz zählen nie.
  if (!zutat && !hatEigenesNomen(e.text.slice(teile[meins][0], teile[meins][1]), e.zeit.text, teile[meins][0] === satz[0])) {
    for (let i = meins - 1; i >= 0 && !zutat; i--) zutat = erste(teile[i]);
  }
  if (zutat) return { name: grossBeginn(kuerzeAmWort(zutat, KD_TIMER_NAME_ZIEL)), quelle: "zutat" };
  return { name: rezeptKurz(e.rezept) || FALLBACK_NAME, quelle: "rezept" };
}

// Nomen, die nichts über das Essen sagen ("bei kleiner Hitze", "im Topf").
const NEUTRALE_NOMEN = new Set(
  "hitze stufe topf pfanne bräter ofen backofen herd deckel seite seiten schüssel form blech rand mal rest teil grad temperatur minute minuten stunde stunden sekunden luft heißluft airfryer korb sieb".split(" "),
);

/** Steht im Teilsatz ein eigenes Nomen (großgeschriebenes Wort, das kein Helfer und kein neutrales Nomen ist)? */
function hatEigenesNomen(teil: string, zeit: string, satzAnfang: boolean): boolean {
  const ohneZeit = teil.replace(zeit, " ");
  const woerter = ohneZeit.match(/\p{L}[\p{L}-]*/gu) ?? [];
  return woerter.some((w, i) => {
    if (i === 0 && satzAnfang) return false;
    if (!/^\p{Lu}/u.test(w) || /^\p{Lu}+$/u.test(w)) return false; // "EL", "TK" sind keine Nomen
    const klein = w.toLocaleLowerCase();
    return !NEUTRALE_NOMEN.has(klein) && !istHelfer(klein);
  });
}

/**
 * Macht aus dem Wunschnamen einen freien: "Nudeln", sonst "Nudeln 2", "Nudeln 3" ... `belegt` sind die Namen aller
 * Timer des Geräts und der gerade abgeschickten Aufträge. Verglichen wird ohne Rücksicht auf Groß-/Kleinschreibung
 * und Leerraum, weil die Bridge einen laufenden Timer gleichen Namens so ersetzt. Höchstens KD_TIMER_NAME_MAX Zeichen.
 */
export function freierTimerName(wunsch: string, belegt: Iterable<string>): string {
  const norm = (t: string) => glatt(t).toLowerCase();
  const benutzt = new Set<string>();
  for (const b of belegt) benutzt.add(norm(b));
  const basis = schneide(glatt(wunsch) || FALLBACK_NAME, KD_TIMER_NAME_MAX - 3).trimEnd();
  if (!benutzt.has(norm(basis))) return basis;
  for (let n = 2; ; n++) {
    const zusatz = ` ${n}`;
    const name = `${schneide(basis, KD_TIMER_NAME_MAX - zusatz.length).trimEnd()}${zusatz}`;
    if (!benutzt.has(norm(name))) return name;
  }
}

export type RezeptNamenZeile = { reiter: number; schritt: number; zeit: string; sekunden: number; name: string; quelle: "zutat" | "rezept" };

/**
 * Die Namen aller Timer-Knöpfe eines Rezepts, ohne Zahlenzusatz. Reine Funktion für Auszählungen über echte Rezepte:
 * `tabs` ist `buildCookView(rezeptAusDerApi).tabs`, optional mit `zugeordnet` je Schritt (`storedStepsForTab`).
 * Reiter und Schritt zählen ab 1. Es gelten dieselben höchstens drei Knöpfe je Schritt wie auf der Seite.
 */
export function timerNamenFuerRezept(
  titel: string,
  tabs: Array<{ steps: string[]; ingredients: Array<{ name: string }>; zugeordnet?: Array<number[] | null> | null }>,
  maxKnoepfe = 3,
): RezeptNamenZeile[] {
  const aus: RezeptNamenZeile[] = [];
  tabs.forEach((tab, r) => {
    tab.steps.forEach((text, s) => {
      for (const z of findeZeitenPos(text).slice(0, maxKnoepfe)) {
        const k = timerKurzname({
          text,
          zeit: z,
          zutaten: tab.ingredients.map((i) => i.name),
          zugeordnet: tab.zugeordnet?.[s] ?? null,
          rezept: titel,
        });
        aus.push({ reiter: r + 1, schritt: s + 1, zeit: z.text, sekunden: z.sekunden, name: k.name, quelle: k.quelle });
      }
    });
  });
  return aus;
}


export type TimerAuftrag = {
  quelle: typeof KD_TIMER_QUELLE;
  art: "timer_stellen";
  id: string;
  name: string;
  sekunden: number;
};

export function timerAuftrag(id: string, name: string, sekunden: number): TimerAuftrag {
  return { quelle: KD_TIMER_QUELLE, art: "timer_stellen", id, name: name.slice(0, KD_TIMER_NAME_MAX), sekunden };
}

/** Ein laufender Timer aus der Meldung `timer` der Erweiterung (Stand aus /lage). */
export type LaufenderTimer = {
  /** Nummer des Timers in der Bridge (ganze Zahl, wird nie wieder vergeben); null, wenn die Erweiterung keine liefert. */
  id: number | null;
  name: string;
  text: string;
  klingelt: boolean;
};

export type RueckwegNachricht =
  | { art: "bereit" }
  | { art: "timer"; timer: LaufenderTimer[] }
  | { art: "timer_antwort"; id: string; ok: boolean; fehler?: string };

/** Liest eine Nachricht der Erweiterung; alles, was nicht genau dem Vertrag entspricht, ist null. */
export function parseRueckweg(data: unknown): RueckwegNachricht | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.quelle !== KD_RUECKWEG_QUELLE) return null;
  if (d.art === "bereit" && d.timer === true) return { art: "bereit" };
  if (d.art === "timer" && Array.isArray(d.timer)) {
    const timer: LaufenderTimer[] = [];
    for (const t of d.timer) {
      if (!t || typeof t !== "object") continue;
      const x = t as Record<string, unknown>;
      if (typeof x.name !== "string") continue;
      const id = typeof x.id === "number" && Number.isSafeInteger(x.id) && x.id >= 0 ? x.id : null;
      timer.push({ id, name: x.name, text: typeof x.text === "string" ? x.text : "", klingelt: x.klingelt === true });
    }
    return { art: "timer", timer };
  }
  if (d.art === "timer_antwort" && typeof d.id === "string" && typeof d.ok === "boolean") {
    return { art: "timer_antwort", id: d.id, ok: d.ok, ...(typeof d.fehler === "string" ? { fehler: d.fehler } : {}) };
  }
  return null;
}
