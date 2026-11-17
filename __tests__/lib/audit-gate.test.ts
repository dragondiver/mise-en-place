import { describe, it, expect } from "vitest";
import { evaluateAudit, EXCEPTIONS } from "../../scripts/audit-gate.mjs";

const GHSA = "GHSA-fc5q-39xc-vjpf";
const NOW = new Date("2026-11-20T12:00:00Z");

function advisory(id: string, name: string, severity = "high") {
  return { source: 1, name, dependency: name, title: `Titel ${id}`, url: `https://github.com/advisories/${id}`, severity, range: "<=1" };
}
function report(vulnerabilities: Record<string, unknown>) {
  return JSON.stringify({ auditReportVersion: 2, vulnerabilities, metadata: {} });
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
    for (const e of EXCEPTIONS) {
      expect(e.ghsa).toMatch(/^GHSA-/);
      expect(e.package && e.reason && e.issue).toBeTruthy();
      expect(e.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(EXCEPTIONS.map((e: { ghsa: string }) => e.ghsa)).toEqual([GHSA]);
  });
});
