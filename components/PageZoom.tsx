"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

const MIN = 1;
const MAX = 6;

/**
 * A page image that can be enlarged and zoomed toward the cursor.
 * Scroll zooms in on the point under the pointer. Drag moves the page once it is enlarged.
 * The highlight is a child of the scaled stage, so it stays on the same figure.
 */
export function PageZoom({ children, resetKey }: { children: ReactNode; resetKey?: string | number }) {
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [resetKey]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      setZoom((current) => {
        const next = clamp(current * factor);
        const scale = next / current;
        setPan((p) => {
          if (next === 1) return { x: 0, y: 0 };
          const raw = { x: px - (px - p.x) * scale, y: py - (py - p.y) * scale };
          const minX = el.clientWidth * (1 - next);
          const minY = el.clientHeight * (1 - next);
          return { x: Math.min(0, Math.max(minX, raw.x)), y: Math.min(0, Math.max(minY, raw.y)) };
        });
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function zoomAt(px: number, py: number, next: number) {
    setZoom((current) => {
      const target = clamp(next);
      const scale = target / current;
      setPan((p) => contain(target, { x: px - (px - p.x) * scale, y: py - (py - p.y) * scale }));
      return target;
    });
  }

  function contain(nextZoom: number, p: { x: number; y: number }) {
    const el = frame.current;
    if (!el || nextZoom <= 1) return { x: 0, y: 0 };
    const minX = el.clientWidth * (1 - nextZoom);
    const minY = el.clientHeight * (1 - nextZoom);
    return { x: Math.min(0, Math.max(minX, p.x)), y: Math.min(0, Math.max(minY, p.y)) };
  }

  function center() {
    const rect = frame.current?.getBoundingClientRect();
    return { x: (rect?.width ?? 0) / 2, y: (rect?.height ?? 0) / 2 };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (zoom <= 1 || event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) return;
    setPan(contain(zoom, { x: start.px + event.clientX - start.x, y: start.py + event.clientY - start.y }));
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  const percent = Math.round(zoom * 100);

  return (
    <div className="page-zoom">
      <div className="page-zoom-bar">
        <span className="help">Scroll to zoom toward the cursor. Drag to move the page.</span>
        <div className="row">
          <button type="button" className="secondary small" onClick={() => zoomAt(center().x, center().y, zoom - 0.5)} disabled={zoom <= MIN}>
            Reduce
          </button>
          <span className="label" style={{ minWidth: 48, textAlign: "center" }}>{percent}%</span>
          <button type="button" className="secondary small" onClick={() => zoomAt(center().x, center().y, zoom + 0.5)}>
            Enlarge
          </button>
          <button type="button" className="secondary small" onClick={() => zoomAt(0, 0, 1)} disabled={zoom === 1}>
            Fit
          </button>
        </div>
      </div>
      <div
        ref={frame}
        className={`page-zoom-frame${zoom > 1 ? " zoomed" : ""}${dragging ? " dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(event) => {
          const rect = frame.current?.getBoundingClientRect();
          if (!rect) return;
          const px = event.clientX - rect.left;
          const py = event.clientY - rect.top;
          zoomAt(px, py, zoom < 2 ? 2.5 : 1);
        }}
      >
        <div className="page-zoom-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function clamp(value: number) {
  return Math.min(MAX, Math.max(MIN, Math.round(value * 100) / 100));
}
