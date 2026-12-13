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

export function RenderHeroBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const nodeCount = Math.min(44, Math.max(22, Math.floor((width * height) / 36000)));
    const nodes: NodePoint[] = Array.from({ length: nodeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.28,
      vy: -0.12 - Math.random() * 0.22,
      radius: 1.2 + Math.random() * 1.6,
      alpha: 0.22 + Math.random() * 0.48,
    }));

    function handleResize() {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }

    window.addEventListener("resize", handleResize);

    function drawFrame() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      // Update & draw floating nodes
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!reduceMotion) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.y < -12) n.y = height + 12;
          if (n.x < -12) n.x = width + 12;
          if (n.x > width + 12) n.x = -12;
        }

        // Subtle connecting hairlines between nearby nodes
        for (let j = i + 1; j < nodes.length; j++) {
          const m = nodes[j];
          const dx = n.x - m.x;
          const dy = n.y - m.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 155) {
            const lineAlpha = (1 - dist / 155) * 0.08;
            ctx.strokeStyle = `rgba(161, 161, 170, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(m.x, m.y);
            ctx.stroke();
          }
        }

        // Glowing node core
        ctx.fillStyle = `rgba(255, 255, 255, ${n.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reduceMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    }

    drawFrame();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-black">
      {/* Subtle Nothing dot-matrix background without white grid lines */}
      <div className="bg-nothing-dots absolute inset-0 opacity-65" />
      {/* Soft top ambient radial glow */}
      <div className="absolute -top-48 left-1/2 h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-zinc-400/[0.04] blur-3xl" />
      {/* Floating connected geometric node canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-70" />
    </div>
  );
}
