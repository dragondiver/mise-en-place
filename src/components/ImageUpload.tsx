"use client";

import { useState, useCallback } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { translateApiError } from "@/lib/api-errors";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIZE = 5 * 1024 * 1024;

export function ImageUpload({
  value,
  onChange,
}: {
  value?: string;
  onChange: (url: string) => void;
}) {
  const t = useTranslations("recipe");
  const tErr = useTranslations("apiErrors");
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(value);
  const [error, setError] = useState("");

  // Follow the `value` prop unless local state has since diverged from it
  // (e.g. right after an upload, before the parent's prop catches up).
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setPreview(value);
  }

  const handleFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      setError("");

      if (!ALLOWED_TYPES.includes(file.type)) {
        e.target.value = "";
        setError(t("invalidImageType"));
        return;
      }
      if (file.size > MAX_SIZE) {
        e.target.value = "";
        setError(t("imageTooLarge"));
        return;
      }

      setUploading(true);
      let apiCode: unknown;

      try {
        // Get signed URL
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentType: file.type, fileSize: file.size }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({})) as { error?: unknown };
          apiCode = data.error;
          throw new Error("Failed to get upload URL");
        }

        const { signedUrl, publicUrl } = (await res.json()) as {
          signedUrl: string;
          publicUrl: string;
        };

        // Upload directly to R2
        const uploadRes = await fetch(signedUrl, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });

        if (!uploadRes.ok) {
          throw new Error("Upload failed");
        }

        setPreview(publicUrl);
        onChange(publicUrl);
      } catch {
        setError(translateApiError(tErr, apiCode, t("uploadFailed")));
      } finally {
        setUploading(false);
      }
    },
    [t, tErr, onChange]
  );

  return (
    <div className="space-y-2">
      <label className="block cursor-pointer">
        {preview ? (
          <div className="relative w-full h-48">
            {/* unoptimized: `preview` kann die fremde Bild-URL eines per
                URL importierten Rezepts sein (recipe-scraper übernimmt
                das og:image der Quellseite, ohne es nach R2 zu kopieren).
                Ohne dieses Flag bräuchte next/image einen remotePattern
                für jeden möglichen Host — genau das Catch-all, das den
                Image-Proxy offen hielt. Für ein Vorschaubild im Formular
                ist Optimierung ohnehin verzichtbar. */}
            <Image src={preview} alt="" fill unoptimized className="object-cover rounded-lg" />
            {uploading ? (
              <div className="absolute inset-0 bg-white/70 flex items-center justify-center rounded-lg">
                <p className="text-sm text-stone-600">{t("uploading")}</p>
              </div>
            ) : (
              <span className="absolute top-2 right-2 bg-white/80 px-2 py-1 rounded text-xs">
                {t("changeImage")}
              </span>
            )}
          </div>
        ) : (
          <div className="border-2 border-dashed border-stone-200 rounded-lg p-8 text-center hover:border-amber-400 transition-colors">
            {uploading ? (
              <p className="text-stone-500">{t("uploading")}</p>
            ) : (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8 mx-auto mb-1 text-stone-400">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
                </svg>
                <p className="text-sm text-stone-500">{t("uploadImage")}</p>
                <p className="text-xs text-stone-400 mt-1">{t("imageHint")}</p>
              </>
            )}
          </div>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFile}
          className="hidden"
          disabled={uploading}
          aria-label={t("uploadImage")}
        />
      </label>
      {error && <p className="text-red-500 text-sm">{error}</p>}
    </div>
  );
}
