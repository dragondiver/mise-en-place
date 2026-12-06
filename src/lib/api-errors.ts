import { NextResponse } from "next/server";

/**
 * Fehlercodes der API. Die Routen kennen die Sprache des Nutzers nicht und
 * liefern deshalb nur einen sprachneutralen Code im Feld `error`; die Seiten
 * übersetzen ihn über messages/*.json (apiErrors.<code>) und fallen bei einem
 * unbekannten Code auf ihren eigenen Text zurück.
 *
 * Eingeführt mit den Import-Routen (#290), ausgeweitet auf Einstellungen,
 * Einladungen und Rezept-Anlegen/-Löschen (#298) und auf die übrigen Routen
 * hinter Web-Seiten (#300). Ausgenommen sind /api/agent/*, /api/oauth/* und
 * /api/auth/* (eigenes, dokumentiertes Format) sowie die Helfer
 * unauthorized() und badRequest() in auth-helpers.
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

export const GENERAL_ERROR_CODES = [
  "invalid_input",
  "invalid_email",
  "not_found",
  "email_code_required",
  "email_code_invalid",
  "email_not_allowed",
  "email_in_use",
  "email_unchanged",
  "email_send_failed",
  "no_valid_fields",
  "cannot_invite_self",
  "already_in_family",
  "user_exists",
  "cannot_delete_self",
  "user_has_content",
  "user_delete_failed",
  "forbidden",
  "not_in_family",
  "cannot_remove_self",
  "invitation_not_found",
  "invalid_date",
  "ai_aggregation_failed",
  "invalid_image_type",
  "invalid_file_size",
  "image_too_large",
  "scan_failed",
  "generate_failed",
] as const;

export const API_ERROR_CODES = [...IMPORT_ERROR_CODES, ...GENERAL_ERROR_CODES] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export function apiError(code: ApiErrorCode, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: code, ...extra }, { status });
}

/** 400 invalid_input; die Feldfehler von zod bleiben als `fieldErrors` für Programme erhalten. */
export function invalidInput(fieldErrors: Record<string, unknown>) {
  return apiError("invalid_input", 400, { fieldErrors });
}

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === "string" && (API_ERROR_CODES as readonly string[]).includes(value);
}

type Translator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/**
 * Übersetzt den Code aus `error`; `t` ist `useTranslations("apiErrors")`.
 * Unbekannte oder fehlende Codes ergeben den Fallback.
 */
export function translateApiError(t: Translator, code: unknown, fallback: string): string {
  if (!isApiErrorCode(code)) return fallback;
  return t.has(code) ? t(code) : fallback;
}
