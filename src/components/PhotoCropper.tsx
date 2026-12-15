"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import ReactCrop, { type Crop, type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";

type Region = { x: number; y: number; w: number; h: number };
type Rotation = 0 | 90 | 180 | 270;

// Rotate a Region (in % of original) into the coordinate space of an image
// that has been rotated `rotation` degrees clockwise.
function rotateRegion(region: Region, rotation: Rotation): Region {
  const { x, y, w, h } = region;
  switch (rotation) {
    case 90:
      return { x: 100 - y - h, y: x, w: h, h: w };
    case 180:
      return { x: 100 - x - w, y: 100 - y - h, w, h };
    case 270:
      return { x: y, y: 100 - x - w, w: h, h: w };
    default:
      return region;
  }
}

// Rotate a File into an upright File based on the AI-detected page rotation.
async function rotateFile(file: File, rotation: Rotation): Promise<File> {
  if (rotation === 0) return file;
  const img = await createImageBitmap(file);
  const swap = rotation === 90 || rotation === 270;
  const canvas = document.createElement("canvas");
  canvas.width = swap ? img.height : img.width;
  canvas.height = swap ? img.width : img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    img.close();
    return file;
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  img.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9)
  );
  if (!blob) return file;
  return new File([blob], file.name, { type: "image/jpeg" });
}

async function cropFile(file: File, region: PercentCrop): Promise<File | null> {
  const img = await createImageBitmap(file);
  const cropX = Math.round((region.x / 100) * img.width);
  const cropY = Math.round((region.y / 100) * img.height);
  const cropW = Math.round((region.width / 100) * img.width);
  const cropH = Math.round((region.height / 100) * img.height);
  if (cropW < 50 || cropH < 50) {
    img.close();
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = cropW;
  canvas.height = cropH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    img.close();
    return null;
  }
  ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  img.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9)
  );
  if (!blob) return null;
  return new File([blob], "recipe-photo.jpg", { type: "image/jpeg" });
}

type Props = {
  file: File;
  initialRegion?: Region;
  rotation?: Rotation;
  onConfirm: (cropped: File) => void;
  onSkip: () => void;
};

export function PhotoCropper({ file, initialRegion, rotation = 0, onConfirm, onSkip }: Props) {
  const t = useTranslations("cropper");
  const [uprightUrl, setUprightUrl] = useState<string | null>(null);
  const [uprightFile, setUprightFile] = useState<File | null>(null);
  const [crop, setCrop] = useState<Crop>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let revoked: string | null = null;
    (async () => {
      const rotated = await rotateFile(file, rotation);
      const url = URL.createObjectURL(rotated);
      revoked = url;
      setUprightFile(rotated);
      setUprightUrl(url);
      if (initialRegion) {
        const r = rotateRegion(initialRegion, rotation);
        setCrop({ unit: "%", x: r.x, y: r.y, width: r.w, height: r.h });
      } else {
        setCrop({ unit: "%", x: 10, y: 10, width: 80, height: 80 });
      }
    })();
    return () => {
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [file, rotation, initialRegion]);

  async function handleConfirm() {
    if (!uprightFile || !crop || crop.width === 0 || crop.height === 0) return;
    setBusy(true);
    const pct: PercentCrop = crop.unit === "%"
      ? (crop as PercentCrop)
      : { unit: "%", x: 0, y: 0, width: 0, height: 0 };
    const cropped = await cropFile(uprightFile, pct);
    setBusy(false);
    if (cropped) onConfirm(cropped);
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-stone-900">{t("title")}</h2>
        <p className="text-sm text-stone-500 mt-1">
          {t("hint")}
        </p>
      </div>

      {uprightUrl ? (
        <div className="bg-stone-100 rounded-xl p-2 flex justify-center">
          <ReactCrop
            crop={crop}
            onChange={(_, percentCrop) => setCrop(percentCrop)}
            keepSelection
            ruleOfThirds
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={uprightUrl} alt="Recipe photo to crop" className="max-h-[60vh] w-auto" />
          </ReactCrop>
        </div>
      ) : (
        <div className="h-48 flex items-center justify-center text-stone-400 text-sm">{t("loading")}</div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onSkip}
          disabled={busy}
          className="flex-1 border border-stone-200 rounded-xl px-4 py-3 text-sm font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-50"
        >
          {t("skip")}
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy || !uprightFile || !crop || (crop.width ?? 0) === 0}
          className="flex-1 bg-amber-600 text-white rounded-xl px-4 py-3 text-sm font-medium hover:bg-amber-700 disabled:opacity-50"
        >
          {busy ? "Speichere…" : "Foto übernehmen"}
        </button>
      </div>
    </div>
  );
}
