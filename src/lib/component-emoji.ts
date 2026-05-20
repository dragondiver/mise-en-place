export function guessComponentEmoji(name: string): string {
  const lower = name.toLowerCase();
  if (/hähnchen|huhn|chicken|geflügel|pute|ente/.test(lower)) return "🍗";
  if (/quinoa|taboulé|tabbouleh|salat|cous/.test(lower)) return "🥗";
  if (/raita|sauce|dip|chutney|tzatziki|joghurt/.test(lower)) return "🥣";
  if (/reis|pilaf|pilau|fried rice/.test(lower)) return "🍚";
  if (/naan|brot|flatbread|pita/.test(lower)) return "🫓";
  if (/suppe|eintopf|curry/.test(lower)) return "🍲";
  if (/fleisch|beef|lamm|rind|schwein/.test(lower)) return "🥩";
  if (/fisch|lachs|thunfisch|garnele/.test(lower)) return "🐟";
  if (/gemüse|veggie|vegan/.test(lower)) return "🥦";
  return "🍽️";
}
