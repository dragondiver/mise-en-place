import { describe, it, expect } from "vitest";
import { evaluateAudit as evaluateWith, EXCEPTIONS } from "../../scripts/audit-gate.mjs";

const GHSA = "GHSA-fc5q-39xc-vjpf";
// Die Produktionsliste ist leer; die Regeln werden mit einer Testausnahme geprüft.
const TEST_EXCEPTIONS = [
  { ghsa: GHSA, package: "picomatch", reason: "Test", issue: "https://example.test/238", expires: "2026-12-15" },
];
type Opts = { now?: Date; exceptions?: typeof TEST_EXCEPTIONS };
const evaluateAudit = (json: string, o: Opts = {}) => evaluateWith(json, { exceptions: TEST_EXCEPTIONS, ...o });
const NOW = new Date("2026-11-20T12:00:00Z");

function advisory(id: string, name: string, severity = "high") {
  return { source: 1, name, dependency: name, title: `Titel ${id}`, url: `https://github.com/advisories/${id}`, severity, range: "<=1" };
}
function report(vulnerabilities: Record<string, unknown>, metadata?: unknown) {
  const count = (sev: string) => Object.values(vulnerabilities).filter((v) => (v as { severity?: string }).severity === sev).length;
  return JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities,
    metadata: metadata === undefined ? { vulnerabilities: { info: 0, low: 0, moderate: count("moderate"), high: count("high"), critical: count("critical") } } : metadata,
  });
}
const picomatch = { name: "picomatch", severity: "high", via: [advisory(GHSA, "picomatch")], effects: ["@parcel/watcher"] };
const watcher = { name: "@parcel/watcher", severity: "high", via: ["picomatch"], effects: [] };

describe("evaluateAudit", () => {
  it("nur die geduldete ID, samt Folgepaket: grün", () => {
    const r = evaluateAudit(report({ picomatch, "@parcel/watcher": watcher }), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.lines.join("\n")).toContain("geduldet (high): @parcel/watcher");
  });

  it("geduldete plus andere high: rot", () => {
    const other = { name: "foo", severity: "high", via: [advisory("GHSA-aaaa-bbbb-cccc", "foo")], effects: [] };
    const r = evaluateAudit(report({ picomatch, "@parcel/watcher": watcher, foo: other }), { now: NOW });
    expect(r.ok).toBe(false);
    expect(r.lines.join("\n")).toContain("ghsa-aaaa-bbbb-cccc");
  });

  it("Folgepaket mit zusätzlicher fremder Quelle: rot", () => {
    const mixed = { ...watcher, via: ["picomatch", advisory("GHSA-aaaa-bbbb-cccc", "@parcel/watcher")] };
    expect(evaluateAudit(report({ picomatch, "@parcel/watcher": mixed }), { now: NOW }).ok).toBe(false);
  });

  it("critical wird wie high behandelt", () => {
    const crit = { name: "foo", severity: "critical", via: [advisory("GHSA-aaaa-bbbb-cccc", "foo", "critical")] };
    expect(evaluateAudit(report({ foo: crit }), { now: NOW }).ok).toBe(false);
  });

  it("gleiche ID bei anderem Paket: rot", () => {
    const other = { name: "anders", severity: "high", via: [advisory(GHSA, "anders")] };
    expect(evaluateAudit(report({ anders: other }), { now: NOW }).ok).toBe(false);
  });

  it("abgelaufen: rot mit klarer Meldung", () => {
    const r = evaluateAudit(report({ picomatch, "@parcel/watcher": watcher }), { now: new Date("2026-12-16T00:00:00Z") });
    expect(r.ok).toBe(false);
    expect(r.lines.join("\n")).toContain("Ausnahme abgelaufen");
  });

  it("am Ablauftag selbst noch grün", () => {
    expect(evaluateAudit(report({ picomatch, "@parcel/watcher": watcher }), { now: new Date("2026-12-15T23:00:00Z") }).ok).toBe(true);
  });

  it("kaputtes JSON, leer, falsches Format, npm-Fehler: rot", () => {
    expect(evaluateAudit("{kaputt", { now: NOW }).ok).toBe(false);
    expect(evaluateAudit("", { now: NOW }).ok).toBe(false);
    expect(evaluateAudit("null", { now: NOW }).ok).toBe(false);
    expect(evaluateAudit(JSON.stringify({ vulnerabilities: {} }), { now: NOW }).ok).toBe(false);
    expect(evaluateAudit(JSON.stringify({ auditReportVersion: 3, vulnerabilities: {} }), { now: NOW }).ok).toBe(false);
    expect(evaluateAudit(JSON.stringify({ error: { code: "ENOLOCK", summary: "x" } }), { now: NOW }).ok).toBe(false);
  });

  it("unbekannte Quelle in der via-Kette oder Advisory ohne GHSA: rot", () => {
    expect(evaluateAudit(report({ "@parcel/watcher": watcher }), { now: NOW }).ok).toBe(false);
    const noId = { name: "foo", severity: "high", via: [{ name: "foo", title: "x", url: "https://example.test/x" }] };
    expect(evaluateAudit(report({ foo: noId }), { now: NOW }).ok).toBe(false);
  });

  it("via-Objekt ohne name mit geduldeter GHSA-URL: rot", () => {
    const { name: _n, ...noName } = advisory(GHSA, "picomatch");
    const pm = { name: "picomatch", severity: "high", via: [noName] };
    expect(evaluateAudit(report({ picomatch: pm }), { now: NOW }).ok).toBe(false);
  });

  it("unbekannte oder fehlende Stufe: rot", () => {
    for (const severity of [undefined, "HIGH", "severe", 3, null]) {
      const v = { name: "foo", ...(severity === undefined ? {} : { severity }), via: [advisory("GHSA-aaaa-bbbb-cccc", "foo")] };
      expect(evaluateAudit(report({ foo: v }, { vulnerabilities: { high: 0, critical: 0 } }), { now: NOW }).ok).toBe(false);
    }
  });

  it("Zusammenfassung meldet high, die Liste enthält keinen Eintrag dieser Stufe: rot", () => {
    const mod = { name: "foo", severity: "moderate", via: [advisory("GHSA-aaaa-bbbb-cccc", "foo", "moderate")] };
    expect(evaluateAudit(report({ foo: mod }, { vulnerabilities: { high: 1, critical: 0 } }), { now: NOW }).ok).toBe(false);
    expect(evaluateAudit(report({}, { vulnerabilities: { high: 0, critical: 2 } }), { now: NOW }).ok).toBe(false);
  });

  it("metadata.vulnerabilities fehlt oder ist unlesbar: rot", () => {
    for (const meta of [{}, null, { vulnerabilities: "x" }, { vulnerabilities: { high: 0 } }]) {
      expect(evaluateAudit(report({ picomatch, "@parcel/watcher": watcher }, meta), { now: NOW }).ok).toBe(false);
    }
    expect(evaluateAudit(JSON.stringify({ auditReportVersion: 2, vulnerabilities: {} }), { now: NOW }).ok).toBe(false);
  });

  it("Kreis in der via-Kette ohne Advisory an der Wurzel: rot", () => {
    const a = { name: "a", severity: "high", via: ["b"] };
    const b = { name: "b", severity: "high", via: ["a"] };
    const r = evaluateAudit(report({ a, b }), { now: NOW });
    expect(r.ok).toBe(false);
    expect(r.lines.join("\n")).toContain("keine Advisory an der Wurzel");
  });

  it("Kreis mit geduldetem Advisory an der Wurzel: grün", () => {
    const a = { name: "a", severity: "high", via: ["b", advisory(GHSA, "picomatch")] };
    const b = { name: "b", severity: "high", via: ["a"] };
    expect(evaluateAudit(report({ a, b }), { now: NOW }).ok).toBe(true);
  });

  it("moderate Funde: grün wie bisher", () => {
    const mod = { name: "foo", severity: "moderate", via: [advisory("GHSA-aaaa-bbbb-cccc", "foo", "moderate")] };
    expect(evaluateAudit(report({ foo: mod }), { now: NOW }).ok).toBe(true);
  });

  it("sauberer Baum: grün, Ausnahme nicht mehr gebraucht ergibt nur eine Warnung", () => {
    const r = evaluateAudit(report({}), { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.lines.join("\n")).toContain("WARNUNG");
    expect(r.lines.join("\n")).toContain(GHSA);
  });

  it("jede Ausnahme hat ID, Paket, Grund, Issue und Ablaufdatum", () => {
    for (const e of [...EXCEPTIONS, ...TEST_EXCEPTIONS]) {
      expect(e.ghsa).toMatch(/^GHSA-/);
      expect(e.package && e.reason && e.issue).toBeTruthy();
      expect(e.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
