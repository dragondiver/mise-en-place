/**
 * `fetch` für die Knöpfe der Weboberfläche (#401): wirft nie. Bei Netzfehler ist
 * `status` 0. So kann kein Aufrufer mit Spinner oder Sperre hängen bleiben.
 * Eine 2xx-Antwort ohne JSON (Anmeldeseite eines WLANs) ist ein Fehler (#410),
 * nur 204 hat zu Recht keinen Inhalt.
 */
export type RequestResult<T> = {
  ok: boolean;
  status: number;
  data?: T;
  /** Fehlercode der API (`error`), für `translateApiError`. */
  code?: unknown;
};

export async function request<T = unknown>(
  url: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown
): Promise<RequestResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      // A FormData body (file upload) brings its own Content-Type.
      ...(body instanceof FormData
        ? { body }
        : body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => undefined);
    return res.ok && (data !== undefined || res.status === 204)
      ? { ok: true, status: res.status, data: data as T | undefined }
      : { ok: false, status: res.status, code: (data as { error?: unknown } | undefined)?.error };
  } catch {
    return { ok: false, status: 0 };
  }
}
