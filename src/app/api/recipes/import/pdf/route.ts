import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: "Keine PDF-Datei gefunden" }, { status: 400 });
  }
  if (file.type !== "application/pdf" && !("name" in file && (file as File).name.endsWith(".pdf"))) {
    return NextResponse.json({ error: "Nur PDF-Dateien werden unterstützt" }, { status: 400 });
  }

  const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "PDF ist zu groß (max. 10 MB)" }, { status: 400 });
  }

  try {
    const { getDocumentProxy, extractText } = await import("unpdf");
    const buffer = await file.arrayBuffer();
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });

    if (!text || text.trim().length < 50) {
      return NextResponse.json({ error: "Kein Text im PDF gefunden" }, { status: 422 });
    }

    const { extractRecipesWithAI } = await import("@/lib/ai");
    // Pass text directly — skip HTML stripping since it's already plain text
    const recipes = await extractRecipesWithAI(text);
    return NextResponse.json({ recipes });
  } catch (err) {
    const message = err instanceof Error ? err.message : "PDF konnte nicht verarbeitet werden";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
