import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getUploadUrl } from "@/lib/r2";

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus extraction + PDF parsing is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_pdf", 60_000, 5))) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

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
    // pdfjs transfers (detaches) the ArrayBuffer it is given, which would
    // leave `buffer` empty for the image extraction and the R2 upload below
    // — hand it a copy instead.
    const pdf = await getDocumentProxy(new Uint8Array(buffer.slice(0)));
    const { text } = await extractText(pdf, { mergePages: true });

    if (!text || text.trim().length < 50) {
      return NextResponse.json({ error: "Kein Text im PDF gefunden" }, { status: 422 });
    }

    const { extractRecipesWithAI, classifyComponentsWithAI } = await import("@/lib/ai");
    const recipes = await extractRecipesWithAI(text, user.locale || "de");

    // For each AI-extracted recipe, classify components if the title suggests multiple
    await Promise.all(
      recipes
        .filter((r) => !r.components && r.ingredients.length >= 6 && /\s+mit\s+\S+\s+\S+|\s+&\s+|\s+\+\s+|\s+und\s+/i.test(r.title))
        .map(async (recipe) => {
          try {
            const classified = await classifyComponentsWithAI(recipe.title, recipe.ingredients, recipe.instructions);
            if (!classified) return;
            recipe.components = classified.map((c) => ({
              name: c.name,
              ingredients: c.ingredientIndices.map((i) => recipe.ingredients[i]).filter(Boolean),
              instructions: [],
            }));
          } catch (err) {
            console.error("[pdf] component classification failed:", err);
          }
        })
    );

    // Attempt to extract an embedded image from the PDF (non-fatal).
    //
    // Uploads go straight through lib/r2 instead of a self-fetch to
    // /api/upload: a server-side fetch() to our own route doesn't carry the
    // caller's session cookie, so that call always came back 401 and this
    // silently never populated an image — this route is already
    // authenticated, so there's nothing left to gate a second time.
    let pdfImageUrl: string | undefined;
    try {
      const { extractFirstImageFromPdf } = await import("@/lib/pdf-images");
      const imageBuffer = await extractFirstImageFromPdf(buffer);
      if (imageBuffer) {
        const key = `recipes/${randomUUID()}.jpg`;
        const { signedUrl, publicUrl } = await getUploadUrl(key, "image/jpeg", imageBuffer.byteLength);
        const putRes = await fetch(signedUrl, {
          method: "PUT",
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          body: imageBuffer as any,
          headers: { "Content-Type": "image/jpeg" },
        });
        if (putRes.ok) pdfImageUrl = publicUrl;
      }
    } catch (imgErr) {
      console.error("PDF image extraction failed (non-fatal):", imgErr);
    }

    if (pdfImageUrl) {
      for (const recipe of recipes) {
        if (!recipe.imageUrl) recipe.imageUrl = pdfImageUrl;
      }
    }

    // Upload PDF to R2 so user can view the original source. Same reasoning
    // as above, plus: /api/upload only allows image content types for
    // browser-facing uploads, so even with a session this call would have
    // been rejected with 400 — going through lib/r2 directly sidesteps that
    // restriction for this already-verified (parsed, non-empty) PDF.
    let pdfSourceUrl: string | undefined;
    try {
      const key = `recipes/${randomUUID()}.pdf`;
      const { signedUrl, publicUrl } = await getUploadUrl(key, "application/pdf", buffer.byteLength);
      const putRes = await fetch(signedUrl, {
        method: "PUT",
        body: buffer,
        headers: { "Content-Type": "application/pdf" },
      });
      if (putRes.ok) pdfSourceUrl = publicUrl;
    } catch (uploadErr) {
      console.error("PDF source upload failed (non-fatal):", uploadErr);
    }

    return NextResponse.json({ recipes, sourceUrl: pdfSourceUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : "PDF konnte nicht verarbeitet werden";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
