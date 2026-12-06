import { NextResponse } from "next/server";

/**
 * Fehlercodes der Import-Routen (/api/recipes/import/*). Die Routen kennen die
 * Sprache des Nutzers nicht und liefern deshalb nur diese Codes im Feld
 * `error`; die Import-Seite übersetzt sie über messages/*.json
 * (recipe.importErrors.<code>).
 */
export const IMPORT_ERROR_CODES = [
  "rate_limited",
  "invalid_url",
  "url_not_public",
  "invalid_text",
  "invalid_recipe",
  "pdf_missing",
  "pdf_wrong_type",
  "pdf_too_large",
  "pdf_no_text",
  "pdf_failed",
  "text_failed",
  "fetch_failed",
  "site_blocked",
  "ai_extraction_failed",
  "translation_failed",
] as const;

export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number];

export function importError(code: ImportErrorCode, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: code, ...extra }, { status });
}

export function isImportErrorCode(value: unknown): value is ImportErrorCode {
  return typeof value === "string" && (IMPORT_ERROR_CODES as readonly string[]).includes(value);
}

type Translator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/** Übersetzt den Code aus `error`; unbekannte oder fehlende Codes ergeben den Fallback. */
export function translateImportError(t: Translator, code: unknown, fallback: string): string {
  if (!isImportErrorCode(code)) return fallback;
  const key = `importErrors.${code}`;
  return t.has(key) ? t(key) : fallback;
}
