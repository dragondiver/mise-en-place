"use client";

import { useState, useCallback } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";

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
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(value);
  const [error, setError] = useState("");

  const handleFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      setError("");

      if (!ALLOWED_TYPES.includes(file.type)) {
        setError(t("invalidImageType"));
        return;
      }
      if (file.size > MAX_SIZE) {
        setError(t("imageTooLarge"));
        return;
      }

      setUploading(true);

      try {
        // Get signed URL
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentType: file.type }),
        });

        if (!res.ok) {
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
        setError(t("uploadFailed"));
      } finally {
        setUploading(false);
      }
    },
    [t, onChange]
  );

  return (
    <div className="space-y-2">
      <label className="block cursor-pointer">
        {preview ? (
          <div className="relative w-full h-48">
            <Image src={preview} alt="" fill className="object-cover rounded-lg" />
            <span className="absolute top-2 right-2 bg-white/80 px-2 py-1 rounded text-xs">
              {t("changeImage")}
            </span>
          </div>
        ) : (
          <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-indigo-400 transition-colors">
            {uploading ? (
              <p className="text-gray-500">{t("uploading")}</p>
            ) : (
              <>
                <p className="text-2xl mb-1">📷</p>
                <p className="text-sm text-gray-500">{t("uploadImage")}</p>
                <p className="text-xs text-gray-400 mt-1">{t("imageHint")}</p>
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
