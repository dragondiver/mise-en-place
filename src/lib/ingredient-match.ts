// Erkennt, ob zwei Zutatennamen dieselbe Zutat in Singular und Plural meinen
// ("Ei"/"Eier", "Tomate"/"Tomaten", "Apfel"/"Äpfel"). Rein deterministisch und
// absichtlich eng: Varianten wie "Joghurt" gegen "Joghurt, natur" gelten als
// verschieden. Ein Wörterbuch für Sonderfälle gibt es nicht.

// Gängige deutsche Plural-Endungen, angehängt an die Singularform.
const PLURAL_SUFFIXES = ["e", "n", "en", "er", "nen", "s"];

// Mit Umlaut im Plural nur die Endungen, die dort üblich sind (Äpfel, Nüsse).
// "er" fehlt bewusst: "Kraut"/"Kräuter" sind in der Küche zwei Dinge.
const UMLAUT_PLURAL_SUFFIXES = ["", "e"];

// Kürzere Formen sind zu oft eigene Wörter ("Ei" + "s" = "Eis").
const MIN_STEM_FOR_S = 3;

function normalize(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
}

function stripUmlauts(s: string): string {
  return s.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u");
}

function isPluralOf(plural: string, singular: string): boolean {
  if (singular.length < 2) return false;
  for (const suffix of PLURAL_SUFFIXES) {
    if (suffix === "s" && singular.length < MIN_STEM_FOR_S) continue;
    if (plural === singular + suffix) return true;
  }
  const withoutUmlauts = stripUmlauts(plural);
  if (withoutUmlauts !== plural) {
    for (const suffix of UMLAUT_PLURAL_SUFFIXES) {
      if (withoutUmlauts === singular + suffix) return true;
    }
  }
  return false;
}

export function isSameIngredientName(a: string, b: string): boolean {
  const x = normalize(a);
  const y = normalize(b);
  if (x === y) return true;
  return isPluralOf(x, y) || isPluralOf(y, x);
}
