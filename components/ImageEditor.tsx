"use client";

import { useEffect, useRef, useState } from "react";
import { outpaintInstruction } from "@/lib/image-resize";

/** Full-screen editor for a generated image (ChatGPT-style):
 *  Markup brush, Comment pins, Remove BG, Erase mask, Resize,
 *  and a "Describe edits" box that sends image + instruction to the
 *  edit API. Image Engine V2: markup/erase strokes become a TRUE
 *  BINARY MASK (white = edit, black = preserve) sent alongside the
 *  untouched original — strokes are never painted onto the photo,
 *  so the model never sees red/orange paint to reproduce. */

type Tool = "markup" | "comment" | "erase" | "resize" | null;
interface Pin { id: number; x: number; y: number; text: string }
interface Stroke { tool: "markup" | "erase"; points: { x: number; y: number }[]; brush: number }
export type MaskKind = "erase" | "markup" | "mixed";

const ASPECTS: { label: string; ratio: number | null }[] = [
  { label: "Original", ratio: null },
  { label: "1:1", ratio: 1 },
  { label: "4:5", ratio: 4 / 5 },
  { label: "16:9", ratio: 16 / 9 },
  { label: "9:16", ratio: 9 / 16 },
];
const SIZES = [512, 768, 1024];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image();
    if (!src.startsWith("data:")) i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
}

export default function ImageEditor({
  src,
  onClose,
  onEdit,
}: {
  src: string;
  onClose: () => void;
  /** instruction + ORIGINAL image + optional binary mask PNG.
   *  Resize also goes through here: AI outpaint to the exact size,
   *  scene filling the frame — no blurred border/letterbox. */
  onEdit: (instruction: string, image: string, mask?: string, maskKind?: MaskKind) => void;
}) {
  const [tool, setTool] = useState<Tool>(null);
  const [instruction, setInstruction] = useState("");
  const [pins, setPins] = useState<Pin[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brush, setBrush] = useState(14);
  const [aspect, setAspect] = useState<number | null>(null);
  const [size, setSize] = useState(1024);
  const [busyLocal, setBusyLocal] = useState(false);
  const [notice, setNotice] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<Stroke | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Redraw overlay strokes whenever they change / stage resizes.
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const draw = () => {
      const rect = stage.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width));
      canvas.height = Math.max(1, Math.round(rect.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const s of strokes) {
        ctx.strokeStyle = s.tool === "erase" ? "rgba(220,38,38,.55)" : "rgba(234,72,29,.9)";
        ctx.lineWidth = s.brush;
        ctx.beginPath();
        s.points.forEach((p, i) => {
          const x = p.x * canvas.width;
          const y = p.y * canvas.height;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [strokes]);

  function relPoint(e: React.PointerEvent): { x: number; y: number } | null {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    const p = relPoint(e);
    if (!p) return;
    if (tool === "comment") {
      const text = window.prompt("Comment for this spot:");
      if (text?.trim()) setPins((prev) => [...prev, { id: Date.now(), x: p.x, y: p.y, text: text.trim().slice(0, 200) }]);
      return;
    }
    if (tool === "markup" || tool === "erase") {
      const stage = stageRef.current;
      if (stage && !stage.hasPointerCapture(e.pointerId)) stage.setPointerCapture(e.pointerId);
      const stroke: Stroke = { tool, points: [p], brush };
      drawingRef.current = stroke;

      // Paint directly to the overlay while drawing. Keep React state
      // untouched until pointer-up; updating it on every pointer event
      // caused a full canvas redraw and an increasingly expensive copy
      // of the entire stroke on every movement (quadratic work).
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        ctx.strokeStyle = tool === "erase" ? "rgba(220,38,38,.55)" : "rgba(234,72,29,.9)";
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = brush;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const x = p.x * canvas.width;
        const y = p.y * canvas.height;
        ctx.beginPath();
        ctx.arc(x, y, brush / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  function onPointerMove(e: React.PointerEvent) {
    const stroke = drawingRef.current;
    if (!stroke) return;
    const p = relPoint(e);
    if (!p) return;
    const previous = stroke.points[stroke.points.length - 1];
    stroke.points.push(p);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx && previous) {
      ctx.strokeStyle = stroke.tool === "erase" ? "rgba(220,38,38,.55)" : "rgba(234,72,29,.9)";
      ctx.lineWidth = stroke.brush;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(previous.x * canvas.width, previous.y * canvas.height);
      ctx.lineTo(p.x * canvas.width, p.y * canvas.height);
      ctx.stroke();
    }
  }
  function onPointerUp() {
    const completed = drawingRef.current;
    if (!completed) return;
    drawingRef.current = null;
    setStrokes((prev) => [...prev, { ...completed, points: [...completed.points] }]);
  }

  /** True binary mask PNG at the image's own aspect: black =
   *  preserve, white = edit here. Strokes are dilated slightly so
   *  the whole marked object edge is inside the edit area. */
  async function buildMask(): Promise<{ mask: string; kind: MaskKind } | null> {
    if (strokes.length === 0) return null;
    const img = await loadImage(src);
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const stageW = stageRef.current?.getBoundingClientRect().width || canvas.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#fff";
    for (const s of strokes) {
      const w = Math.max(6, (s.brush / stageW) * canvas.width * 1.35);
      ctx.lineWidth = w;
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0].x * canvas.width, s.points[0].y * canvas.height, w / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      s.points.forEach((p, i) => {
        const x = p.x * canvas.width;
        const y = p.y * canvas.height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    const kinds = new Set(strokes.map((s) => s.tool));
    const kind: MaskKind = kinds.size > 1 ? "mixed" : strokes[0].tool;
    return { mask: canvas.toDataURL("image/png"), kind };
  }

  async function submit(instructionOverride?: string) {
    const typed = (instructionOverride ?? instruction).trim();
    // A typed aspect ("16:9") is handled by the parent as an AI
    // outpaint to that exact size — no border/pad/crop resizing.
    // Resize tool open + send pressed with nothing typed = apply the
    // selected aspect/size instead of an empty AI edit.
    if (!typed && tool === "resize" && strokes.length === 0 && pins.length === 0) {
      await applyResize();
      return;
    }
    const parts: string[] = [];
    if (typed) parts.push(typed);
    if (strokes.some((s) => s.tool === "erase"))
      parts.push("Remove/erase everything inside the masked area and fill it naturally to match the surroundings.");
    if (strokes.some((s) => s.tool === "markup"))
      parts.push("Apply the edit only inside the masked area.");
    pins.forEach((pin, i) =>
      parts.push(`Comment ${i + 1} at position (${Math.round(pin.x * 100)}%, ${Math.round(pin.y * 100)}%): ${pin.text}`),
    );
    if (parts.length === 0) { setNotice("Describe the edit, draw on the image, or add a comment first."); return; }
    setBusyLocal(true);
    try {
      const built = await buildMask();
      // Original travels untouched; mask rides alongside it.
      onEdit(parts.join(" "), src, built?.mask, built?.kind);
    } catch {
      onEdit(parts.join(" "), src);
    } finally {
      setBusyLocal(false);
    }
  }

  async function applyResize() {
    // AI outpaint/regeneration to the exact selected size, scene
    // filling the whole frame — no blurred border, letterbox or
    // plain crop (user correction 2026-12-22).
    setBusyLocal(true);
    try {
      const label = ASPECTS.find((a) => a.ratio === aspect)?.label || "Original";
      let ratio = aspect;
      if (ratio === null) {
        const img = await loadImage(src);
        ratio = img.naturalWidth / img.naturalHeight;
      }
      onEdit(outpaintInstruction({ label, ratio, size }, ""), src);
    } catch {
      setNotice("Could not resize this image.");
    } finally {
      setBusyLocal(false);
    }
  }

  async function share() {
    try {
      if (navigator.share) { await navigator.share({ title: "Menova AI image", url: window.location.href }); return; }
      await navigator.clipboard?.writeText(window.location.href);
      setNotice("Link copied.");
    } catch { /* user cancelled */ }
  }

  const toolBtn = (t: Tool, label: string, icon: string) => (
    <button
      type="button"
      className={`maiEdTool${tool === t ? " on" : ""}`}
      aria-pressed={tool === t}
      onClick={() => setTool(tool === t ? null : t)}
    >
      <span aria-hidden="true">{icon}</span> {label}
    </button>
  );

  return (
    <div className="maiEditorOverlay" role="dialog" aria-modal="true" aria-label="Edit image" onClick={onClose}>
      <div className="maiEditor" onClick={(e) => e.stopPropagation()}>
        <div className="maiEditorHead">
          <b>Edit image</b>
          <span className="maiEditorHeadBtns">
            <a className="maiEdIconBtn" href={src} download="menova-ai-image.jpg" title="Download" aria-label="Download image">⬇</a>
            <button type="button" className="maiEdIconBtn" title="Share" aria-label="Share image" onClick={share}>↗</button>
            <button type="button" className="maiEdIconBtn" title="Close" aria-label="Close editor" onClick={onClose}>✕</button>
          </span>
        </div>

        <div
          ref={stageRef}
          className={`maiEditorStage${tool === "markup" || tool === "erase" ? " drawing" : ""}${tool === "comment" ? " pinning" : ""}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={onPointerUp}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Image being edited" draggable={false} />
          <canvas ref={canvasRef} className="maiEditorCanvas" aria-hidden="true" />
          {pins.map((pin, i) => (
            <button
              key={pin.id}
              type="button"
              className="maiEdPin"
              style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
              title={`${pin.text} (click to remove)`}
              aria-label={`Comment ${i + 1}: ${pin.text}. Click to remove.`}
              onClick={(e) => { e.stopPropagation(); setPins((prev) => prev.filter((p) => p.id !== pin.id)); }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {i + 1}
            </button>
          ))}
        </div>

        {(tool === "markup" || tool === "erase") && (
          <div className="maiEdSubBar">
            <label>
              Brush
              <input type="range" min={4} max={48} value={brush} onChange={(e) => setBrush(Number(e.target.value))} aria-label="Brush size" />
            </label>
            <button type="button" onClick={() => setStrokes((prev) => prev.slice(0, -1))} disabled={strokes.length === 0}>Undo</button>
            <button type="button" onClick={() => setStrokes([])} disabled={strokes.length === 0}>Clear</button>
            <span>{tool === "erase" ? "Paint over what to remove" : "Draw on the area to change"}</span>
          </div>
        )}
        {tool === "comment" && (
          <div className="maiEdSubBar"><span>Tap anywhere on the image to add a comment pin.</span></div>
        )}
        {tool === "resize" && (
          <div className="maiEdSubBar maiEdResize">
            {ASPECTS.map((a) => (
              <button key={a.label} type="button" className={aspect === a.ratio ? "on" : ""} onClick={() => setAspect(a.ratio)}>{a.label}</button>
            ))}
            <span className="maiEdResizeSep" aria-hidden="true" />
            {SIZES.map((s) => (
              <button key={s} type="button" className={size === s ? "on" : ""} onClick={() => setSize(s)}>{s}px</button>
            ))}
            <button type="button" className="maiEdApply" onClick={applyResize} disabled={busyLocal}>Apply resize</button>
          </div>
        )}
        {pins.length > 0 && (
          <ul className="maiEdPinList">
            {pins.map((pin, i) => <li key={pin.id}><b>{i + 1}.</b> {pin.text}</li>)}
          </ul>
        )}
        {notice && <p className="maiEdNotice" role="status">{notice}</p>}

        <div className="maiEdToolbar" role="toolbar" aria-label="Image edit tools">
          {toolBtn("markup", "Markup", "✏️")}
          {toolBtn("comment", "Comment", "💬")}
          <button type="button" className="maiEdTool" disabled={busyLocal} onClick={() => submit("Remove the background, transparent background")}>
            <span aria-hidden="true">🪄</span> Remove BG
          </button>
          {toolBtn("erase", "Erase", "🧽")}
          {toolBtn("resize", "Resize", "⛶")}
        </div>

        <form
          className="maiEdDescribe"
          onSubmit={(e) => { e.preventDefault(); submit(); }}
        >
          <span className="maiEdPlus" aria-hidden="true">+</span>
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Describe edits"
            aria-label="Describe edits"
            maxLength={500}
          />
          <button type="submit" className="maiEdSend" aria-label="Send edit" disabled={busyLocal}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  );
}
