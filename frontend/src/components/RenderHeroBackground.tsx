"use client";

import { useEffect, useRef } from "react";

interface NodePoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
}

const FRAME_INTERVAL_MS = 42; // ~24fps smooth ambient drift with low CPU/GPU load
const MAX_DIST_SQ = 145 * 145;

export function RenderHeroBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let lastDraw = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const nodeCount = Math.min(20, Math.max(12, Math.floor((width * height) / 68000)));
    const nodes: NodePoint[] = Array.from({ length: nodeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.4,
      vy: -0.18 - Math.random() * 0.25,
      radius: 1.2 + Math.random() * 1.4,
      alpha: 0.2 + Math.random() * 0.45,
    }));

    function handleResize() {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }

    function renderStep(advance: boolean) {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (advance) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.y < -12) n.y = height + 12;
          if (n.x < -12) n.x = width + 12;
          if (n.x > width + 12) n.x = -12;
        }

        for (let j = i + 1; j < nodes.length; j++) {
          const m = nodes[j];
          const dx = n.x - m.x;
          const dy = n.y - m.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < MAX_DIST_SQ) {
            const lineAlpha = (1 - Math.sqrt(distSq) / 145) * 0.08;
            ctx.strokeStyle = `rgba(161, 161, 170, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(m.x, m.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = `rgba(255, 255, 255, ${n.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function loop(ts: number) {
      if (document.visibilityState === "hidden") {
        rafId = 0;
        return;
      }
      if (ts - lastDraw >= FRAME_INTERVAL_MS) {
        lastDraw = ts;
        renderStep(true);
      }
      rafId = requestAnimationFrame(loop);
    }

    function onVisibility() {
      if (reduceMotion) return;
      if (document.visibilityState === "visible" && rafId === 0) {
        lastDraw = 0;
        rafId = requestAnimationFrame(loop);
      } else if (document.visibilityState === "hidden" && rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", onVisibility);

    if (reduceMotion) {
      renderStep(false);
    } else {
      renderStep(false);
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-black">
      <div className="bg-nothing-dots absolute inset-0 opacity-65" />
      <div className="absolute -top-48 left-1/2 h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-zinc-400/[0.04] blur-3xl" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-70" />
    </div>
  );
}
