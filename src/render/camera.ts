/**
 * 2D camera over a world measured in pixels. Handles zoom limits, bounds and pan inertia.
 * `x`/`y` is the world point at the centre of the screen.
 */
export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  minScale = 0.25;
  maxScale = 2.5;
  private vx = 0;
  private vy = 0;

  constructor(
    public worldW: number,
    public worldH: number,
    public viewW: number,
    public viewH: number,
  ) {
    this.updateLimits();
  }

  resize(viewW: number, viewH: number) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.updateLimits();
    this.setScale(this.scale);
  }

  /** The map always fills the screen: the smallest zoom shows the whole region edge to edge. */
  private updateLimits() {
    this.minScale = Math.max(this.viewW / this.worldW, this.viewH / this.worldH);
    this.maxScale = Math.max(this.minScale * 1.5, 2);
  }

  setScale(s: number) {
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, s));
    this.clamp();
  }

  centerOn(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.clamp();
  }

  /** Move by a screen-space delta (finger movement). */
  panBy(dxScreen: number, dyScreen: number) {
    this.x -= dxScreen / this.scale;
    this.y -= dyScreen / this.scale;
    this.clamp();
  }

  /** Zoom by `factor` keeping the world point under screen (sx, sy) fixed. */
  zoomAt(factor: number, sx: number, sy: number) {
    const before = this.screenToWorld(sx, sy);
    this.setScale(this.scale * factor);
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp();
  }

  fling(vxScreen: number, vyScreen: number) {
    this.vx = vxScreen;
    this.vy = vyScreen;
  }

  stop() {
    this.vx = 0;
    this.vy = 0;
  }

  /** Advance inertia; dt in seconds. */
  update(dt: number) {
    if (Math.abs(this.vx) < 5 && Math.abs(this.vy) < 5) {
      this.vx = this.vy = 0;
      return;
    }
    this.panBy(this.vx * dt, this.vy * dt);
    const decay = Math.exp(-dt * 5);
    this.vx *= decay;
    this.vy *= decay;
  }

  screenToWorld(sx: number, sy: number) {
    return {
      x: this.x + (sx - this.viewW / 2) / this.scale,
      y: this.y + (sy - this.viewH / 2) / this.scale,
    };
  }

  private clamp() {
    const hw = this.viewW / (2 * this.scale);
    const hh = this.viewH / (2 * this.scale);
    this.x = this.worldW <= hw * 2 ? this.worldW / 2 : Math.min(this.worldW - hw, Math.max(hw, this.x));
    this.y = this.worldH <= hh * 2 ? this.worldH / 2 : Math.min(this.worldH - hh, Math.max(hh, this.y));
  }
}
