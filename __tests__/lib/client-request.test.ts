import { describe, it, expect, vi, afterEach } from "vitest";
import { request } from "@/lib/client-request";

afterEach(() => vi.unstubAllGlobals());
const answer = (value: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(value));

describe("request", () => {
  it("wirft bei Netzfehler nicht", async () => {
    answer(() => Promise.reject(new TypeError("offline")));
    expect(await request("/x", "DELETE")).toEqual({ ok: false, status: 0 });
  });

  it("wirft bei einer Antwort ohne JSON nicht", async () => {
    answer(async () => new Response("<html>502</html>", { status: 502 }));
    expect(await request("/x", "POST", {})).toEqual({ ok: false, status: 502, code: undefined });
    answer(async () => new Response("<html>", { status: 200 }));
    expect(await request("/x", "POST", {})).toEqual({ ok: false, status: 200, code: undefined });
  });

  it("204 ohne Inhalt ist ein Erfolg (Einladung löschen)", async () => {
    answer(async () => new Response(null, { status: 204 }));
    expect(await request("/x", "DELETE")).toEqual({ ok: true, status: 204, data: undefined });
  });

  it("reicht Daten und Fehlercode durch", async () => {
    answer(async () => new Response('{"error":"forbidden"}', { status: 403 }));
    expect((await request("/x", "PUT", {})).code).toBe("forbidden");
    answer(async () => new Response('{"id":"1"}', { status: 201 }));
    expect((await request("/x", "PUT", {})).data).toEqual({ id: "1" });
  });
});

describe("request: GET und FormData (#410)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("schickt FormData unverändert, ohne eigenen Content-Type", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const form = new FormData();
    await request("/x", "POST", form);
    expect(fetchMock).toHaveBeenCalledWith("/x", { method: "POST", body: form });
  });
});
