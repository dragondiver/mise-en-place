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
const KNOWN_SEVERITIES = new Set(["info", "low", "moderate", "high", "critical"]);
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

  // Zusammenfassung von npm: ohne sie (oder ohne Zahlen) können wir die Liste nicht gegenprüfen.
  const summary = report.metadata?.vulnerabilities;
  if (!summary || typeof summary !== "object" || !Number.isFinite(summary.high) || !Number.isFinite(summary.critical)) {
    return fail("metadata.vulnerabilities fehlt oder ist unlesbar; die Liste lässt sich nicht gegenprüfen.");
  }

  /**
   * Beurteilt einen Eintrag. Gibt { problem, advisories } zurück: `problem` ist null,
   * wenn alles geduldet ist; `advisories` zählt die geduldeten Advisories an der Wurzel
   * der Kette. Eine Kette ohne Advisory (z. B. ein Kreis) ist kein Beleg für "geduldet".
   */
  function judge(name, trail) {
    if (trail.includes(name)) return { problem: null, advisories: 0 }; // Kreis: liefert selbst nichts
    const v = vulns[name];
    if (!v || !Array.isArray(v.via) || v.via.length === 0) return { problem: `${name}: keine Quelle bekannt`, advisories: 0 };
    let advisories = 0;
    for (const via of v.via) {
      if (typeof via === "string") {
        if (!vulns[via]) return { problem: `${name}: Quelle "${via}" ist unbekannt`, advisories: 0 };
        const inner = judge(via, [...trail, name]);
        if (inner.problem) return inner;
        advisories += inner.advisories;
        continue;
      }
      const id = typeof via?.url === "string" ? via.url.match(GHSA_RE)?.[0]?.toLowerCase() : undefined;
      if (!id) return { problem: `${name}: Advisory ohne GHSA-ID (${via?.title ?? "ohne Titel"})`, advisories: 0 };
      seenGhsa.add(id);
      // Ohne Paketname in der Quelle bleibt das Tor zu.
      const ex = exceptions.find((e) => e.ghsa.toLowerCase() === id && typeof via.name === "string" && e.package === via.name);
      if (!ex) return { problem: `${name}: ${id} (${via.title ?? "ohne Titel"}) ist nicht geduldet`, advisories: 0 };
      if (todayIso > ex.expires) {
        return { problem: `${name}: Ausnahme abgelaufen für ${ex.ghsa} (bis ${ex.expires}, ${ex.issue})`, advisories: 0 };
      }
      advisories += 1;
    }
    return { problem: null, advisories };
  }

  let checked = 0;
  for (const [name, v] of Object.entries(vulns)) {
    if (!KNOWN_SEVERITIES.has(v?.severity)) {
      problems.push(`${name}: unbekannte oder fehlende Stufe (${JSON.stringify(v?.severity)})`);
      continue;
    }
    if (!FAILING_SEVERITIES.has(v.severity)) continue;
    checked += 1;
    const { problem, advisories } = judge(name, []);
    if (problem) problems.push(`${v.severity}: ${problem}`);
    else if (advisories === 0) problems.push(`${v.severity}: ${name}: keine Advisory an der Wurzel der Kette (Kreis?)`);
    else lines.push(`geduldet (${v.severity}): ${name}`);
  }
  if (summary.high + summary.critical > 0 && checked === 0) {
    problems.push(
      `metadata meldet ${summary.high} high und ${summary.critical} critical, aber die Liste enthält keinen Eintrag dieser Stufen`
    );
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
