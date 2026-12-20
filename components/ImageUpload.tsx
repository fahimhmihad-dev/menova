"use client";

import { useState } from "react";
import { uploadImage } from "@/lib/image";
import { BrandSpinner } from "@/components/BrandLoader";

/** Reusable admin image upload: pick any image → auto-resized + converted
 *  to WebP in the browser → uploaded to Supabase Storage → public URL.
 *  Use this for every image field so the site stays fast. */
export default function ImageUpload({
  label,
  value,
  onChange,
  maxDimension = 1600,
}: {
  label: string;
  value?: string;
  onChange: (url: string) => void;
  maxDimension?: number;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setNote("");
    try {
      const { url, optimized } = await uploadImage(file, { maxDimension });
      setPreview(optimized.previewUrl);
      onChange(url);
      setNote(`WebP ${optimized.width}×${optimized.height} · ${Math.round(optimized.originalBytes / 1024)}KB → ${Math.round(optimized.optimizedBytes / 1024)}KB ✓ Press Save to apply.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  const shown = preview || value;
  return (
    <div className="uploadField">
      <span>{label}</span>
      {shown && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt={label} className="uploadPreview" />
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label className="btn btnOutline" style={{ width: "auto", cursor: "pointer" }}>
          {busy ? <><BrandSpinner /> Optimizing…</> : "Upload image (auto WebP)"}
          <input type="file" accept="image/*" hidden disabled={busy}
            onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {value && (
          <button type="button" className="btn btnOutline" style={{ width: "auto" }}
            onClick={() => { setPreview(""); onChange(""); setNote("Reset to default — press Save to apply."); }}>
            Reset to default
          </button>
        )}
      </div>
      {note && <small style={{ color: "var(--gray)" }}>{note}</small>}
    </div>
  );
}
