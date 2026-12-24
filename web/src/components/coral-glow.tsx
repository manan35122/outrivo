"use client";

import { useEffect, useRef } from "react";
import styles from "./coral-glow.module.css";

export default function CoralGlow() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const glow = ref.current;
    const panel = glow?.parentElement;
    if (!glow || !panel) return;
    const enabled = matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)");
    let frame = 0, last = 0, x = 0, y = 0, clientX = 0, clientY = 0;
    let visible = false;

    function hide() {
      visible = false;
      cancelAnimationFrame(frame);
      frame = 0;
      glow!.style.opacity = "0";
    }

    function draw(time: number) {
      frame = 0;
      const rect = panel!.getBoundingClientRect();
      const tx = clientX - rect.left, ty = clientY - rect.top;
      if (tx < 0 || ty < 0 || tx > rect.width || ty > rect.height) return hide();
      // Start at the entry point and ease with a refresh-rate independent response.
      const ease = visible ? 1 - Math.exp(-Math.max(1, time - last) / 75) : 1;
      x += (tx - x) * ease;
      y += (ty - y) * ease;
      last = time;
      glow!.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
      if (!visible) glow!.style.opacity = "1";
      visible = true;
      if (Math.hypot(tx - x, ty - y) > 0.25) frame = requestAnimationFrame(draw);
    }

    function move(event: PointerEvent) {
      if (!enabled.matches || event.pointerType === "touch") return hide();
      clientX = event.clientX;
      clientY = event.clientY;
      if (!frame) {
        last = performance.now() - 16;
        frame = requestAnimationFrame(draw);
      }
    }
    function reposition() {
      if (visible && !frame) frame = requestAnimationFrame(draw);
    }
    panel.addEventListener("pointermove", move);
    panel.addEventListener("pointerleave", hide);
    panel.addEventListener("pointercancel", hide);
    window.addEventListener("blur", hide);
    window.addEventListener("scroll", reposition, { passive: true });
    enabled.addEventListener("change", hide);
    return () => {
      hide();
      panel.removeEventListener("pointermove", move);
      panel.removeEventListener("pointerleave", hide);
      panel.removeEventListener("pointercancel", hide);
      window.removeEventListener("blur", hide);
      window.removeEventListener("scroll", reposition);
      enabled.removeEventListener("change", hide);
    };
  }, []);
  return <span aria-hidden="true" ref={ref} className={styles.glow} />;
}
