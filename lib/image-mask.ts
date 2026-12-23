import sharp from "sharp";

/**
 * True binary mask handling (Image Engine V2), server side.
 *
 * The editor sends the ORIGINAL image plus a separate binary mask
 * PNG (white = edit here, black = preserve) instead of painting
 * red/orange strokes onto the photo. Providers that accept a mask
 * get it delivered (see adaptPromptForProvider); regardless of
 * provider, compositeOutsideMask() then guarantees the result:
 * pixels outside the (feathered) mask are the original's, so a
 * localized edit can never silently repaint the whole frame.
 */

export interface MaskStats {
  width: number;
  height: number;
  /** Fraction of pixels that are white (edit area), 0..1. */
  coverage: number;
  valid: boolean;
  reason?: string;
}

export async function maskStats(maskBuf: Buffer): Promise<MaskStats> {
  try {
    const { data, info } = await sharp(maskBuf)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height) return { width: 0, height: 0, coverage: 0, valid: false, reason: "empty" };
    let white = 0;
    for (let i = 0; i < data.length; i++) if (data[i] > 127) white++;
    const coverage = white / data.length;
    if (coverage < 0.0005) return { width: info.width, height: info.height, coverage, valid: false, reason: "mask-empty" };
    if (coverage > 0.97) return { width: info.width, height: info.height, coverage, valid: false, reason: "mask-covers-all" };
    return { width: info.width, height: info.height, coverage, valid: true };
  } catch {
    return { width: 0, height: 0, coverage: 0, valid: false, reason: "undecodable" };
  }
}

/** Resize a mask to exact dimensions as a clean binary PNG
 *  (for providers that take a mask field / second image). */
export async function maskPngAt(maskBuf: Buffer, width: number, height: number): Promise<Buffer<ArrayBuffer>> {
  return sharp(maskBuf)
    .resize(width, height, { fit: "fill" })
    .greyscale()
    .threshold(127)
    .png()
    .toBuffer();
}

/**
 * Blend edited result over the original through the feathered
 * mask: inside = result, outside = original, soft edge between.
 * Result is first cover-fitted to the original's exact dimensions
 * (providers often return a different size), so the delivered
 * image keeps the original's framing and untouched pixels.
 */
export async function compositeOutsideMask(
  originalBuf: Buffer,
  resultBuf: Buffer,
  maskBuf: Buffer,
): Promise<Buffer> {
  const meta = await sharp(originalBuf).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) return resultBuf;
  const [orig, res, mask] = await Promise.all([
    sharp(originalBuf).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer(),
    sharp(resultBuf).resize(width, height, { fit: "cover", position: "centre" }).removeAlpha().raw().toBuffer(),
    // Feather: blur the binary mask a few px so the seam is invisible.
    sharp(maskBuf).resize(width, height, { fit: "fill" }).greyscale().blur(Math.max(1, Math.round(Math.max(width, height) / 256))).raw().toBuffer(),
  ]);
  const out = Buffer.alloc(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    const a = mask[p] / 255; // 1 = take edited, 0 = keep original
    const i = p * 3;
    out[i] = Math.round(res[i] * a + orig[i] * (1 - a));
    out[i + 1] = Math.round(res[i + 1] * a + orig[i + 1] * (1 - a));
    out[i + 2] = Math.round(res[i + 2] * a + orig[i + 2] * (1 - a));
  }
  return sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 94 }).toBuffer();
}
