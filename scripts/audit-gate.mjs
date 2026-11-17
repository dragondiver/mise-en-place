#!/usr/bin/env node
/**
 * Tor für den Produktionsbaum (ersetzt `npm audit --audit-level=high --omit=dev`
 * im Audit-Job). Verhalten wie bisher: Jede Meldung ab Stufe high lässt den Job
 * scheitern. Neu ist nur eine kleine, befristete Liste geduldeter Advisories.
 *
 * Regeln:
 * - Ein Advisory gilt nur dann als geduldet, wenn alle seine Quellen ("via")
 *   auf geduldete GHSA-IDs zurückgehen. Folgepakete (z. B. @parcel/watcher als
 *   Folge von picomatch) werden über ihre "via"-Kette beurteilt.
 * - Jede Ausnahme hat ein Ablaufdatum. Danach scheitert der Job mit
 *   "Ausnahme abgelaufen".
 * - Taucht eine geduldete ID nicht mehr auf, ist das nur eine Warnung.
 * - Lässt sich die Ausgabe von npm audit nicht lesen, scheitert der Job.
 *   Das Skript wird nie still grün.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/**
 * Geduldete Advisories. Neue Einträge nur mit Grund, Issue und Ablaufdatum.
 * Nach dem Ablauf (oder sobald es eine gepatchte Version gibt) entfernen.
 */
export const EXCEPTIONS = [
  {
    ghsa: "GHSA-fc5q-39xc-vjpf",
    package: "picomatch",
    // Bis 4.0.7 betroffen, es gibt keine gepatchte Version (first_patched_version: null).
    // Kommt über next-intl -> @parcel/watcher; dort nur im Dateibeobachter der Message-
    // Extraktion benutzt, die dieses Projekt nicht einschaltet.
    reason: "ReDoS in picomatch, keine gepatchte Version; nur über den Dateibeobachter von next-intl erreichbar",
    issue: "https://github.com/dragondiver/mise-en-place/issues/238",
    expires: "2026-12-15",
  },
];

const FAILING_SEVERITIES = new Set(["high", "critical"]);
const GHSA_RE = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/i;

/**
 * Wertet die JSON-Ausgabe von `npm audit --json` aus.
 * @param {string} jsonText stdout von npm audit
 * @param {{ now?: Date, exceptions?: typeof EXCEPTIONS }} [options]
 * @returns {{ ok: boolean, lines: string[] }}
 */
export function evaluateAudit(jsonText, { now = new Date(), exceptions = EXCEPTIONS } = {}) {
  const lines = [];
  const fail = (msg) => ({ ok: false, lines: [...lines, `FEHLER: ${msg}`] });

  let report;
  try {
    report = JSON.parse(jsonText);
  } catch {
    return fail("Die Ausgabe von npm audit ist kein JSON und kann nicht ausgewertet werden.");
  }
  if (!report || typeof report !== "object") return fail("Unbekanntes Format der npm-audit-Ausgabe.");
  if (report.error) return fail(`npm audit meldet einen Fehler: ${JSON.stringify(report.error).slice(0, 300)}`);
  if (report.auditReportVersion !== 2 || !report.vulnerabilities || typeof report.vulnerabilities !== "object") {
    return fail("Unbekanntes Format der npm-audit-Ausgabe (erwartet auditReportVersion 2 mit vulnerabilities).");
  }

  const vulns = report.vulnerabilities;
  const seenGhsa = new Set();
  const problems = [];
  const todayIso = now.toISOString().slice(0, 10);

  /** Gibt null zurück, wenn der Eintrag geduldet ist, sonst den Grund. */
  function judge(name, trail) {
    if (trail.includes(name)) return null; // Kreis: kein neuer Grund
    const v = vulns[name];
    if (!v || !Array.isArray(v.via) || v.via.length === 0) return `${name}: keine Quelle bekannt`;
    for (const via of v.via) {
      if (typeof via === "string") {
        if (!vulns[via]) return `${name}: Quelle "${via}" ist unbekannt`;
        const inner = judge(via, [...trail, name]);
        if (inner) return inner;
        continue;
      }
      const id = typeof via?.url === "string" ? via.url.match(GHSA_RE)?.[0]?.toLowerCase() : undefined;
      if (!id) return `${name}: Advisory ohne GHSA-ID (${via?.title ?? "ohne Titel"})`;
      seenGhsa.add(id);
      const ex = exceptions.find((e) => e.ghsa.toLowerCase() === id && (!via.name || e.package === via.name));
      if (!ex) return `${name}: ${id} (${via.title ?? "ohne Titel"}) ist nicht geduldet`;
      if (todayIso > ex.expires) return `${name}: Ausnahme abgelaufen für ${ex.ghsa} (bis ${ex.expires}, ${ex.issue})`;
    }
    return null;
  }

  for (const [name, v] of Object.entries(vulns)) {
    if (!FAILING_SEVERITIES.has(v.severity)) continue;
    const problem = judge(name, []);
    if (problem) problems.push(`${v.severity}: ${problem}`);
    else lines.push(`geduldet (${v.severity}): ${name}`);
  }

  // Auch geduldete IDs in Einträgen unterhalb von high sehen wir, damit die Warnung stimmt.
  for (const v of Object.values(vulns)) {
    for (const via of v.via ?? []) {
      const id = typeof via?.url === "string" ? via.url.match(GHSA_RE)?.[0]?.toLowerCase() : undefined;
      if (id) seenGhsa.add(id);
    }
  }
  for (const ex of exceptions) {
    if (!seenGhsa.has(ex.ghsa.toLowerCase())) {
      lines.push(`WARNUNG: Ausnahme ${ex.ghsa} (${ex.package}) wird nicht mehr gebraucht, bitte aus ${"scripts/audit-gate.mjs"} entfernen (${ex.issue}).`);
    }
  }

  if (problems.length > 0) {
    return { ok: false, lines: [...lines, ...problems.map((p) => `FEHLER: ${p}`)] };
  }
  lines.push("Keine nicht geduldeten Advisories ab Stufe high im Produktionsbaum.");
  return { ok: true, lines };
}

function main() {
  const run = spawnSync("npm", ["audit", "--json", "--omit=dev"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.error) {
    console.error(`FEHLER: npm audit ließ sich nicht starten: ${run.error.message}`);
    process.exit(1);
  }
  // npm audit endet mit Exit-Code 1, sobald es Funde gibt; entscheidend ist die JSON-Ausgabe.
  const result = evaluateAudit(run.stdout);
  for (const line of result.lines) console.log(line);
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
