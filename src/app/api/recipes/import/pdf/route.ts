import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/api-errors";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getUploadUrl } from "@/lib/r2";

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus extraction + PDF parsing is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_pdf", 60_000, 5))) {
    return apiError("rate_limited", 429);
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!file || !(file instanceof Blob)) {
    return apiError("pdf_missing", 400);
  }
  if (file.type !== "application/pdf" && !("name" in file && (file as File).name.endsWith(".pdf"))) {
    return apiError("pdf_wrong_type", 400);
  }

  const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
  if (file.size > MAX_SIZE) {
    return apiError("pdf_too_large", 400);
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
      return apiError("pdf_no_text", 422);
    }

    const { extractRecipesWithAI } = await import("@/lib/ai");
    const { classifyComponentsForRecipes } = await import("@/lib/component-classification");
    const recipes = await extractRecipesWithAI(text, user.locale || "de");

    // Titel deutet auf mehrere Komponenten: Zutaten und Schritte aufteilen.
    await classifyComponentsForRecipes(recipes);

    // Attempt to extract embedded images from the PDF (non-fatal). All
    // candidates go to R2 right away so the preview card can offer them; the
    // ones the user does not pick stay in the bucket (lib/r2 deletes nothing).
    //
    // Uploads go straight through lib/r2 instead of a self-fetch to
    // /api/upload: a server-side fetch() to our own route doesn't carry the
    // caller's session cookie, so that call always came back 401 and this
    // silently never populated an image — this route is already
    // authenticated, so there's nothing left to gate a second time.
    const imageCandidates: string[] = [];
    try {
      const { extractImagesFromPdf } = await import("@/lib/pdf-images");
      for (const imageBuffer of await extractImagesFromPdf(buffer)) {
        try {
          const key = `recipes/${randomUUID()}.jpg`;
          const { signedUrl, publicUrl } = await getUploadUrl(key, "image/jpeg", imageBuffer.byteLength);
          const putRes = await fetch(signedUrl, {
            method: "PUT",
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            body: imageBuffer as any,
            headers: { "Content-Type": "image/jpeg" },
          });
          if (putRes.ok) imageCandidates.push(publicUrl);
        } catch (uploadErr) {
          console.error("PDF image upload failed (non-fatal):", uploadErr);
        }
      }
    } catch (imgErr) {
      console.error("PDF image extraction failed (non-fatal):", imgErr);
    }

    // Ohne Auswahl im Client bleibt es beim ersten Bild.
    if (imageCandidates.length > 0) {
      for (const recipe of recipes) {
        if (!recipe.imageUrl) recipe.imageUrl = imageCandidates[0];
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

    return NextResponse.json({ recipes, sourceUrl: pdfSourceUrl, imageCandidates });
  } catch (err) {
    console.error("[import/pdf] failed:", err);
    return apiError("pdf_failed", 502);
  }
}
