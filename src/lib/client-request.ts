/**
 * `fetch` für die Knöpfe der Weboberfläche (#401): wirft nie. Bei Netzfehler ist
 * `status` 0, bei einer Antwort, die kein JSON ist, fehlt `data`. So kann kein
 * Aufrufer mit Spinner oder Sperre hängen bleiben.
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
    return res.ok
      ? { ok: true, status: res.status, data: data as T | undefined }
      : { ok: false, status: res.status, code: (data as { error?: unknown } | undefined)?.error };
  } catch {
    return { ok: false, status: 0 };
  }
}
