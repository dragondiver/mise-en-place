/**
 * Erfundene Rezepte der Schaufenster-Familie (mise-en-place#264).
 * Jedes Rezept gehört zu einem Foto aus bilder/<bild>.jpg (erzeugt von bilder.py)
 * und liegt auf Deutsch und Englisch vor: Die deutsche und die englische
 * Familie bekommen je ihre Sprache, damit auch die englischen Screenshots
 * keine deutschen Rezepte zeigen.
 */

export type Unit =
  | "g" | "kg" | "ml" | "l" | "stueck" | "el" | "tl" | "prise"
  | "bund" | "dose" | "packung" | "handvoll"
  | "zweig" | "stiel";

export type Kategorie =
  | "Obst & Gemüse" | "Fleisch & Fisch" | "Milchprodukte & Eier"
  | "Brot & Backwaren" | "Nudeln, Reis & Getreide" | "Konserven & Fertigprodukte"
  | "Gewürze & Kräuter" | "Öle & Essig" | "Sonstiges";

export type Sprache = "de" | "en";

export type Zutat = { de: string; en: string; menge: number; einheit: Unit; kategorie: Kategorie };

export type Rezept = {
  bild: string;
  portionen: number;
  vorbereiten: number;
  kochen: number;
  /** Schlüssel in TAGS */
  tags: string[];
  de: { titel: string; beschreibung: string; schritte: string[] };
  en: { titel: string; beschreibung: string; schritte: string[] };
  zutaten: Zutat[];
};

/** Erfundene Nährwerte je Portion: kcal, Eiweiß, Fett, gesättigtes Fett, Kohlenhydrate, Zucker, Ballaststoffe. */
export const NAEHRWERTE: Record<string, [number, number, number, number, number, number, number]> = {
  "shakshuka": [340, 19, 22, 7, 15, 11, 5],
  "spaghetti-pomodoro": [520, 18, 12, 3, 85, 9, 6],
  "kuerbissuppe": [230, 6, 10, 2, 28, 10, 6],
  "pfannkuchen": [410, 12, 14, 8, 60, 15, 3],
  "ofengemuese": [260, 9, 15, 6, 22, 14, 7],
  "lachs-ofen": [560, 38, 28, 6, 36, 4, 7],
  "griechischer-salat": [380, 13, 32, 12, 12, 9, 4],
  "pilzrisotto": [480, 14, 15, 8, 67, 4, 3],
  "apfelkuchen": [420, 6, 18, 11, 58, 28, 3],
  "kichererbsen-curry": [510, 17, 21, 12, 62, 8, 14],
};

export const TAGS: Record<string, Record<Sprache, string>> = {
  vegetarisch: { de: "vegetarisch", en: "vegetarian" },
  vegan: { de: "vegan", en: "vegan" },
  schnell: { de: "schnell", en: "quick" },
  suppe: { de: "Suppe", en: "soup" },
  backen: { de: "Backen", en: "baking" },
  fisch: { de: "Fisch", en: "fish" },
  fruehstueck: { de: "Frühstück", en: "breakfast" },
  pasta: { de: "Pasta", en: "pasta" },
  herbst: { de: "Herbst", en: "autumn" },
  ofen: { de: "Ofengericht", en: "oven dish" },
};

const z = (de: string, en: string, menge: number, einheit: Unit, kategorie: Kategorie): Zutat => ({ de, en, menge, einheit, kategorie });

export const REZEPTE: Rezept[] = [
  {
    bild: "shakshuka", portionen: 2, vorbereiten: 10, kochen: 25, tags: ["vegetarisch", "schnell"],
    de: {
      titel: "Shakshuka mit Feta",
      beschreibung: "Eier in würziger Tomaten-Paprika-Sauce, direkt aus der Pfanne.",
      schritte: [
        "Zwiebel und Paprika würfeln und in Olivenöl weich dünsten.",
        "Knoblauch, Kreuzkümmel und Paprikapulver kurz mitrösten, Tomaten dazugeben und 10 Minuten einkochen.",
        "Mit Salz abschmecken, vier Mulden in die Sauce drücken und die Eier hineingleiten lassen.",
        "Zugedeckt 6 bis 8 Minuten stocken lassen, Feta darüber bröseln und mit Petersilie servieren.",
      ],
    },
    en: {
      titel: "Shakshuka with feta",
      beschreibung: "Eggs poached in a spiced tomato and pepper sauce, straight from the pan.",
      schritte: [
        "Dice the onion and pepper and soften them in olive oil.",
        "Briefly toast the garlic, cumin and paprika, add the tomatoes and simmer for 10 minutes.",
        "Season with salt, press four hollows into the sauce and slide in the eggs.",
        "Cover and let set for 6 to 8 minutes, crumble feta over the top and serve with parsley.",
      ],
    },
    zutaten: [
      z("Eier", "Eggs", 4, "stueck", "Milchprodukte & Eier"),
      z("Dosentomaten", "Canned tomatoes", 1, "dose", "Konserven & Fertigprodukte"),
      z("Rote Paprika", "Red pepper", 1, "stueck", "Obst & Gemüse"),
      z("Zwiebel", "Onion", 1, "stueck", "Obst & Gemüse"),
      z("Knoblauch", "Garlic", 2, "stueck", "Obst & Gemüse"),
      z("Feta", "Feta", 100, "g", "Milchprodukte & Eier"),
      z("Kreuzkümmel", "Cumin", 1, "tl", "Gewürze & Kräuter"),
      z("Olivenöl", "Olive oil", 2, "el", "Öle & Essig"),
    ],
  },
  {
    bild: "spaghetti-pomodoro", portionen: 4, vorbereiten: 10, kochen: 20, tags: ["vegetarisch", "pasta", "schnell"],
    de: {
      titel: "Spaghetti Pomodoro",
      beschreibung: "Die einfache Tomatensauce, die jeder im Haus mag.",
      schritte: [
        "Knoblauch in Olivenöl glasig anschwitzen, Tomaten zugeben und 15 Minuten leise köcheln lassen.",
        "Spaghetti in reichlich Salzwasser bissfest kochen und etwas Nudelwasser aufheben.",
        "Nudeln mit der Sauce und einem Schuss Nudelwasser mischen.",
        "Mit Basilikum und Parmesan servieren.",
      ],
    },
    en: {
      titel: "Spaghetti pomodoro",
      beschreibung: "The simple tomato sauce everyone in the house likes.",
      schritte: [
        "Sweat the garlic in olive oil until translucent, add the tomatoes and simmer gently for 15 minutes.",
        "Cook the spaghetti al dente in plenty of salted water and keep a little pasta water.",
        "Toss the pasta with the sauce and a splash of pasta water.",
        "Serve with basil and parmesan.",
      ],
    },
    zutaten: [
      z("Spaghetti", "Spaghetti", 400, "g", "Nudeln, Reis & Getreide"),
      z("Dosentomaten", "Canned tomatoes", 2, "dose", "Konserven & Fertigprodukte"),
      z("Knoblauch", "Garlic", 2, "stueck", "Obst & Gemüse"),
      z("Basilikum", "Basil", 1, "bund", "Gewürze & Kräuter"),
      z("Parmesan", "Parmesan", 60, "g", "Milchprodukte & Eier"),
      z("Olivenöl", "Olive oil", 3, "el", "Öle & Essig"),
    ],
  },
  {
    bild: "kuerbissuppe", portionen: 4, vorbereiten: 15, kochen: 30, tags: ["suppe", "herbst", "vegan"],
    de: {
      titel: "Kürbissuppe mit Kernen",
      beschreibung: "Cremig, ohne Sahne, mit gerösteten Kürbiskernen.",
      schritte: [
        "Kürbis und Kartoffeln würfeln, Zwiebel und Ingwer fein hacken.",
        "Alles in Öl anrösten, mit Gemüsebrühe aufgießen und 20 Minuten weich kochen.",
        "Fein pürieren und mit Salz und einem Spritzer Zitrone abschmecken.",
        "Mit gerösteten Kürbiskernen und Kürbiskernöl servieren.",
      ],
    },
    en: {
      titel: "Pumpkin soup with seeds",
      beschreibung: "Creamy without cream, topped with toasted pumpkin seeds.",
      schritte: [
        "Dice the pumpkin and potatoes, finely chop the onion and ginger.",
        "Fry everything in oil, add the vegetable stock and cook for 20 minutes until soft.",
        "Blend until smooth and season with salt and a squeeze of lemon.",
        "Serve with toasted pumpkin seeds and pumpkin seed oil.",
      ],
    },
    zutaten: [
      z("Hokkaido-Kürbis", "Hokkaido pumpkin", 800, "g", "Obst & Gemüse"),
      z("Kartoffeln", "Potatoes", 2, "stueck", "Obst & Gemüse"),
      z("Zwiebel", "Onion", 1, "stueck", "Obst & Gemüse"),
      z("Ingwer", "Ginger", 1, "el", "Gewürze & Kräuter"),
      z("Gemüsebrühe", "Vegetable stock", 800, "ml", "Konserven & Fertigprodukte"),
      z("Kürbiskerne", "Pumpkin seeds", 3, "el", "Sonstiges"),
      z("Zitrone", "Lemon", 1, "stueck", "Obst & Gemüse"),
    ],
  },
  {
    bild: "pfannkuchen", portionen: 4, vorbereiten: 10, kochen: 20, tags: ["fruehstueck", "vegetarisch", "backen"],
    de: {
      titel: "Dicke Pfannkuchen mit Heidelbeeren",
      beschreibung: "Locker, goldbraun und mit Beeren, am Sonntag zum Frühstück.",
      schritte: [
        "Mehl, Backpulver, Zucker und eine Prise Salz mischen.",
        "Milch, Eier und geschmolzene Butter verrühren und kurz unter die Mehlmischung rühren, Klümpchen dürfen bleiben.",
        "Teig in einer beschichteten Pfanne portionsweise ausbacken, Heidelbeeren auf die Oberseite streuen.",
        "Wenden, goldbraun backen und mit Ahornsirup servieren.",
      ],
    },
    en: {
      titel: "Fluffy blueberry pancakes",
      beschreibung: "Light, golden and full of berries, for Sunday breakfast.",
      schritte: [
        "Mix flour, baking powder, sugar and a pinch of salt.",
        "Whisk milk, eggs and melted butter and fold briefly into the flour mix, lumps are fine.",
        "Cook the batter in batches in a non-stick pan and scatter blueberries on top.",
        "Flip, cook until golden and serve with maple syrup.",
      ],
    },
    zutaten: [
      z("Mehl", "Flour", 250, "g", "Nudeln, Reis & Getreide"),
      z("Milch", "Milk", 300, "ml", "Milchprodukte & Eier"),
      z("Eier", "Eggs", 2, "stueck", "Milchprodukte & Eier"),
      z("Butter", "Butter", 40, "g", "Milchprodukte & Eier"),
      z("Backpulver", "Baking powder", 2, "tl", "Sonstiges"),
      z("Heidelbeeren", "Blueberries", 150, "g", "Obst & Gemüse"),
      z("Ahornsirup", "Maple syrup", 4, "el", "Sonstiges"),
    ],
  },
  {
    bild: "ofengemuese", portionen: 4, vorbereiten: 15, kochen: 35, tags: ["vegetarisch", "ofen"],
    de: {
      titel: "Ofengemüse mit Feta und Thymian",
      beschreibung: "Alles auf ein Blech, der Ofen macht die Arbeit.",
      schritte: [
        "Backofen auf 200 Grad vorheizen.",
        "Möhren, Zucchini, Paprika und rote Zwiebeln in grobe Stücke schneiden und mit Olivenöl, Salz und Thymian mischen.",
        "Auf einem Blech 30 Minuten rösten, einmal wenden.",
        "Feta darüber bröseln und weitere 5 Minuten backen.",
      ],
    },
    en: {
      titel: "Oven vegetables with feta and thyme",
      beschreibung: "Everything on one tray, the oven does the work.",
      schritte: [
        "Preheat the oven to 200 degrees C.",
        "Cut carrots, zucchini, pepper and red onions into chunks and toss with olive oil, salt and thyme.",
        "Roast on a tray for 30 minutes, turning once.",
        "Crumble feta over the top and bake for another 5 minutes.",
      ],
    },
    zutaten: [
      z("Möhren", "Carrots", 4, "stueck", "Obst & Gemüse"),
      z("Zucchini", "Zucchini", 2, "stueck", "Obst & Gemüse"),
      z("Paprika", "Bell pepper", 2, "stueck", "Obst & Gemüse"),
      z("Rote Zwiebeln", "Red onions", 2, "stueck", "Obst & Gemüse"),
      z("Feta", "Feta", 150, "g", "Milchprodukte & Eier"),
      z("Thymian", "Thyme", 1, "bund", "Gewürze & Kräuter"),
      z("Olivenöl", "Olive oil", 4, "el", "Öle & Essig"),
    ],
  },
  {
    bild: "lachs-ofen", portionen: 2, vorbereiten: 10, kochen: 25, tags: ["fisch", "ofen"],
    de: {
      titel: "Ofenlachs mit Dill und Kartoffeln",
      beschreibung: "Zarter Lachs mit Zitrone, dazu Salzkartoffeln und grüne Bohnen.",
      schritte: [
        "Kartoffeln waschen, halbieren und in Salzwasser 15 Minuten garen.",
        "Lachs auf ein Blech legen, mit Olivenöl, Salz, Zitronenscheiben und Dill belegen.",
        "Bei 180 Grad 12 bis 15 Minuten garen.",
        "Bohnen 6 Minuten kochen und alles zusammen anrichten.",
      ],
    },
    en: {
      titel: "Oven salmon with dill and potatoes",
      beschreibung: "Tender salmon with lemon, served with boiled potatoes and green beans.",
      schritte: [
        "Wash the potatoes, halve them and cook in salted water for 15 minutes.",
        "Place the salmon on a tray and top with olive oil, salt, lemon slices and dill.",
        "Bake at 180 degrees C for 12 to 15 minutes.",
        "Boil the beans for 6 minutes and plate everything together.",
      ],
    },
    zutaten: [
      z("Lachsfilet", "Salmon fillet", 300, "g", "Fleisch & Fisch"),
      z("Kleine Kartoffeln", "Baby potatoes", 400, "g", "Obst & Gemüse"),
      z("Grüne Bohnen", "Green beans", 200, "g", "Obst & Gemüse"),
      z("Dill", "Dill", 1, "bund", "Gewürze & Kräuter"),
      z("Zitrone", "Lemon", 1, "stueck", "Obst & Gemüse"),
      z("Olivenöl", "Olive oil", 2, "el", "Öle & Essig"),
    ],
  },
  {
    bild: "griechischer-salat", portionen: 2, vorbereiten: 15, kochen: 0, tags: ["vegetarisch", "schnell"],
    de: {
      titel: "Griechischer Salat",
      beschreibung: "Knackig, salzig und ohne Kochen fertig.",
      schritte: [
        "Tomaten in Spalten, Gurke in Stücke und Zwiebel in dünne Ringe schneiden.",
        "Mit Oliven in eine Schüssel geben.",
        "Feta als Block darauflegen, mit Oregano bestreuen und Olivenöl darüberträufeln.",
      ],
    },
    en: {
      titel: "Greek salad",
      beschreibung: "Crisp, salty and ready without any cooking.",
      schritte: [
        "Cut the tomatoes into wedges, the cucumber into chunks and the onion into thin rings.",
        "Put them in a bowl with the olives.",
        "Lay the feta on top as a slab, sprinkle with oregano and drizzle with olive oil.",
      ],
    },
    zutaten: [
      z("Tomaten", "Tomatoes", 4, "stueck", "Obst & Gemüse"),
      z("Gurke", "Cucumber", 1, "stueck", "Obst & Gemüse"),
      z("Rote Zwiebel", "Red onion", 1, "stueck", "Obst & Gemüse"),
      z("Schwarze Oliven", "Black olives", 1, "handvoll", "Konserven & Fertigprodukte"),
      z("Feta", "Feta", 200, "g", "Milchprodukte & Eier"),
      z("Oregano", "Oregano", 1, "tl", "Gewürze & Kräuter"),
      z("Olivenöl", "Olive oil", 3, "el", "Öle & Essig"),
    ],
  },
  {
    bild: "pilzrisotto", portionen: 4, vorbereiten: 15, kochen: 30, tags: ["vegetarisch", "herbst"],
    de: {
      titel: "Pilzrisotto",
      beschreibung: "Cremig, mit Parmesan und kräftig gebratenen Champignons.",
      schritte: [
        "Pilze in Scheiben schneiden und in einer Pfanne kräftig anbraten, beiseitestellen.",
        "Zwiebel in Butter glasig dünsten, Reis zugeben und kurz mitrösten.",
        "Nach und nach heiße Brühe angießen und unter Rühren etwa 20 Minuten garen.",
        "Pilze, Parmesan und Petersilie unterheben.",
      ],
    },
    en: {
      titel: "Mushroom risotto",
      beschreibung: "Creamy, with parmesan and well-browned mushrooms.",
      schritte: [
        "Slice the mushrooms, fry them hard in a pan and set aside.",
        "Sweat the onion in butter, add the rice and toast briefly.",
        "Add hot stock a ladle at a time, stirring, for about 20 minutes.",
        "Fold in the mushrooms, parmesan and parsley.",
      ],
    },
    zutaten: [
      z("Risottoreis", "Risotto rice", 300, "g", "Nudeln, Reis & Getreide"),
      z("Champignons", "Mushrooms", 400, "g", "Obst & Gemüse"),
      z("Zwiebel", "Onion", 1, "stueck", "Obst & Gemüse"),
      z("Gemüsebrühe", "Vegetable stock", 1, "l", "Konserven & Fertigprodukte"),
      z("Parmesan", "Parmesan", 80, "g", "Milchprodukte & Eier"),
      z("Butter", "Butter", 30, "g", "Milchprodukte & Eier"),
      z("Petersilie", "Parsley", 1, "bund", "Gewürze & Kräuter"),
    ],
  },
  {
    bild: "apfelkuchen", portionen: 8, vorbereiten: 25, kochen: 45, tags: ["backen", "herbst", "vegetarisch"],
    de: {
      titel: "Apfelkuchen mit Streuseln",
      beschreibung: "Saftiger Rührteig, Äpfel obendrauf und knusprige Streusel.",
      schritte: [
        "Butter und Zucker cremig rühren, Eier einzeln unterschlagen, Mehl und Backpulver unterheben.",
        "Teig in eine gefettete Form streichen und die geschälten Apfelspalten darauf verteilen.",
        "Für die Streusel Mehl, Zucker und Butter verkneten und über die Äpfel krümeln.",
        "Bei 180 Grad etwa 45 Minuten backen und mit Puderzucker bestäuben.",
      ],
    },
    en: {
      titel: "Apple crumble cake",
      beschreibung: "Moist sponge, apples on top and crisp crumble.",
      schritte: [
        "Cream the butter and sugar, beat in the eggs one at a time, fold in flour and baking powder.",
        "Spread the batter in a greased tin and arrange the peeled apple slices on top.",
        "For the crumble, rub together flour, sugar and butter and sprinkle over the apples.",
        "Bake at 180 degrees C for about 45 minutes and dust with powdered sugar.",
      ],
    },
    zutaten: [
      z("Äpfel", "Apples", 5, "stueck", "Obst & Gemüse"),
      z("Mehl", "Flour", 350, "g", "Nudeln, Reis & Getreide"),
      z("Butter", "Butter", 200, "g", "Milchprodukte & Eier"),
      z("Zucker", "Sugar", 180, "g", "Sonstiges"),
      z("Eier", "Eggs", 3, "stueck", "Milchprodukte & Eier"),
      z("Backpulver", "Baking powder", 2, "tl", "Sonstiges"),
      z("Puderzucker", "Powdered sugar", 2, "el", "Sonstiges"),
    ],
  },
  {
    bild: "kichererbsen-curry", portionen: 4, vorbereiten: 10, kochen: 25, tags: ["vegan", "schnell"],
    de: {
      titel: "Kichererbsen-Curry mit Spinat",
      beschreibung: "Kokosmilch, Currypaste und Spinat, dazu Basmatireis.",
      schritte: [
        "Reis nach Packungsangabe kochen.",
        "Zwiebel und Knoblauch anbraten, Currypaste kurz mitrösten.",
        "Kichererbsen, Kokosmilch und Tomaten zugeben und 15 Minuten köcheln lassen.",
        "Spinat unterheben, bis er zusammenfällt, mit Koriander und Reis servieren.",
      ],
    },
    en: {
      titel: "Chickpea and spinach curry",
      beschreibung: "Coconut milk, curry paste and spinach, served with basmati rice.",
      schritte: [
        "Cook the rice according to the packet.",
        "Fry the onion and garlic, briefly toast the curry paste.",
        "Add the chickpeas, coconut milk and tomatoes and simmer for 15 minutes.",
        "Fold in the spinach until it wilts and serve with coriander and rice.",
      ],
    },
    zutaten: [
      z("Kichererbsen", "Chickpeas", 2, "dose", "Konserven & Fertigprodukte"),
      z("Kokosmilch", "Coconut milk", 400, "ml", "Konserven & Fertigprodukte"),
      z("Blattspinat", "Spinach", 250, "g", "Obst & Gemüse"),
      z("Currypaste", "Curry paste", 2, "el", "Gewürze & Kräuter"),
      z("Basmatireis", "Basmati rice", 250, "g", "Nudeln, Reis & Getreide"),
      z("Zwiebel", "Onion", 1, "stueck", "Obst & Gemüse"),
      z("Koriander", "Coriander", 1, "bund", "Gewürze & Kräuter"),
    ],
  },
];

/**
 * Erfundenes Profil je Rezept für die Kochbuch-Bilder (#157): Küche, Ernährungsform, Saison.
 * Das Gemüse-Blech fehlt absichtlich, damit die Anzeige "unbekannt" zeigt.
 */
export const PROFILE: Record<string, { cuisine: string; diet: "vegan" | "vegetarisch" | "fleisch"; season: number[] }> = {
  "shakshuka": { cuisine: "orientalisch", diet: "vegetarisch", season: [6, 7, 8, 9] },
  "spaghetti-pomodoro": { cuisine: "italienisch", diet: "vegetarisch", season: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  "kuerbissuppe": { cuisine: "international", diet: "vegan", season: [9, 10, 11] },
  "pfannkuchen": { cuisine: "deutsch", diet: "vegetarisch", season: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  "lachs-ofen": { cuisine: "international", diet: "fleisch", season: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  "griechischer-salat": { cuisine: "griechisch", diet: "vegetarisch", season: [5, 6, 7, 8, 9] },
  "pilzrisotto": { cuisine: "italienisch", diet: "vegetarisch", season: [9, 10, 11] },
  "apfelkuchen": { cuisine: "deutsch", diet: "vegetarisch", season: [9, 10, 11, 12] },
  "kichererbsen-curry": { cuisine: "indisch", diet: "vegan", season: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
};
