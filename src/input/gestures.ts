/**
 * Touch gestures: one-finger pan (with fling), two-finger pinch zoom, tap, long-press.
 * Uses Pointer Events so it also works with a mouse/trackpad during development.
 */
export interface GestureHandlers {
  onPan(dx: number, dy: number): void;
  onZoom(factor: number, cx: number, cy: number): void;
  /** Two-finger twist, radians (optional). */
  onRotate?(dAngle: number): void;
  onFling(vx: number, vy: number): void;
  onTouchStart(): void;
  onTap(x: number, y: number): void;
  onLongPress(x: number, y: number): void;
}

const TAP_SLOP = 10; // px a finger may wander and still count as a tap
const TAP_MAX_MS = 350;
const LONG_PRESS_MS = 550;

export function attachGestures(el: HTMLElement, h: GestureHandlers): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let moved = false;
  let multi = false;
  let pinchDist = 0;
  let pinchMid = { x: 0, y: 0 };
  let pinchAngle = 0;
  let longTimer: number | undefined;
  // Recent samples for fling velocity.
  let samples: { x: number; y: number; t: number }[] = [];

  const clearLong = () => {
    if (longTimer !== undefined) clearTimeout(longTimer);
    longTimer = undefined;
  };

  const pinchState = () => {
    const [a, b] = [...pointers.values()];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  };

  const down = (e: PointerEvent) => {
    el.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    h.onTouchStart();
    if (pointers.size === 1) {
      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      moved = false;
      multi = false;
      samples = [{ x: e.clientX, y: e.clientY, t: startTime }];
      clearLong();
      longTimer = window.setTimeout(() => {
        if (!moved && !multi && pointers.size === 1) h.onLongPress(startX, startY);
        longTimer = undefined;
      }, LONG_PRESS_MS);
    } else if (pointers.size === 2) {
      multi = true;
      clearLong();
      const s = pinchState();
      pinchDist = s.dist;
      pinchMid = s.mid;
      pinchAngle = s.angle;
    }
  };

  const move = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (pointers.size >= 2) {
      const s = pinchState();
      if (pinchDist > 0) h.onZoom(s.dist / pinchDist, s.mid.x, s.mid.y);
      h.onPan(s.mid.x - pinchMid.x, s.mid.y - pinchMid.y);
      let da = s.angle - pinchAngle;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      h.onRotate?.(da);
      pinchDist = s.dist;
      pinchMid = s.mid;
      pinchAngle = s.angle;
      return;
    }

    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) > TAP_SLOP) {
      moved = true;
      clearLong();
    }
    if (moved) {
      h.onPan(dx, dy);
      const t = performance.now();
      samples.push({ x: e.clientX, y: e.clientY, t });
      while (samples.length > 2 && t - samples[0].t > 100) samples.shift();
    }
  };

  const up = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    clearLong();
    if (pointers.size === 1) {
      // Pinch ended with one finger still down: continue as a pan from here without a jump.
      const [p] = [...pointers.values()];
      samples = [{ x: p.x, y: p.y, t: performance.now() }];
      moved = true;
      return;
    }
    if (pointers.size > 0) return;

    const dt = performance.now() - startTime;
    if (!moved && !multi && dt < TAP_MAX_MS) {
      h.onTap(e.clientX, e.clientY);
    } else if (moved && samples.length >= 2) {
      const a = samples[0];
      const b = samples[samples.length - 1];
      const st = (b.t - a.t) / 1000;
      if (st > 0 && performance.now() - b.t < 80) h.onFling((b.x - a.x) / st, (b.y - a.y) / st);
    }
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    h.onZoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  };

  // Stop iOS Safari's own pinch-zoom / double-tap zoom.
  const block = (e: Event) => e.preventDefault();

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  document.addEventListener('gesturestart', block);
  document.addEventListener('gesturechange', block);

  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
    document.removeEventListener('gesturestart', block);
    document.removeEventListener('gesturechange', block);
  };
}
