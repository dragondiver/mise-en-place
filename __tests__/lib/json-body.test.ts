import { describe, it, expect } from "vitest";
import { readWebJsonBody } from "@/lib/json-body";

function req(body: string): Request {
  return new Request("http://localhost/x", { method: "POST", body });
}

describe("readWebJsonBody", () => {
  it("gibt ein Objekt durch", async () => {
    const r = await readWebJsonBody(req('{"a":1}'));
    expect(r).toEqual({ ok: true, body: { a: 1 } });
  });

  it("gibt ein leeres Objekt durch", async () => {
    const r = await readWebJsonBody(req("{}"));
    expect(r.ok).toBe(true);
  });

  it.each(["null", "[]", '[{"a":1}]', "42", '"text"', "true", "{nicht json", ""])(
    "lehnt %s mit 400 invalid_input ab",
    async (raw) => {
      const r = await readWebJsonBody(req(raw));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.response.status).toBe(400);
      expect(((await r.response.json()) as { error: string }).error).toBe("invalid_input");
    },
  );
});
