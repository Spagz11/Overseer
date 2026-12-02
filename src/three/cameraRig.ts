import * as THREE from 'three';
import { type Terrain, groundHeight } from '../sim/world/terrain';

/**
 * Tilted overseer camera: orbits a ground target. Zooming in lowers the angle towards the
 * horizon (like Manor Lords); zooming out looks more steeply down for an overview.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  tx: number;
  tz: number;
  yaw = Math.PI * 0.75;
  dist = 22;
  minDist = 6;
  maxDist = 95;
  private vx = 0;
  private vz = 0;

  constructor(
    private terrain: Terrain,
    aspect: number,
    x: number,
    z: number,
  ) {
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 400);
    this.tx = x;
    this.tz = z;
    this.apply();
  }

  get pitch() {
    const t = (this.dist - this.minDist) / (this.maxDist - this.minDist);
    return 0.6 + Math.sqrt(Math.max(0, t)) * 0.5; // ~34° close up … ~63° overview
  }

  private worldPerPixel(viewH: number) {
    return (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / viewH;
  }

  panBy(dx: number, dy: number, viewH: number) {
    const k = this.worldPerPixel(viewH);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const fwd = dy / Math.max(0.35, Math.sin(this.pitch));
    this.tx += (-rx * dx + fx * fwd) * k;
    this.tz += (-rz * dx + fz * fwd) * k;
    this.clamp();
  }

  zoom(f: number) {
    this.dist = Math.min(this.maxDist, Math.max(this.minDist, this.dist / f));
  }

  rotate(da: number) {
    this.yaw -= da;
  }

  fling(vx: number, vy: number, viewH: number) {
    this.vx = vx;
    this.vz = vy;
    void viewH;
  }

  stop() {
    this.vx = this.vz = 0;
  }

  update(dt: number, viewH: number) {
    if (Math.abs(this.vx) > 5 || Math.abs(this.vz) > 5) {
      this.panBy(this.vx * dt, this.vz * dt, viewH);
      const decay = Math.exp(-dt * 5);
      this.vx *= decay;
      this.vz *= decay;
    }
    this.apply();
  }

  private clamp() {
    const s = this.terrain.size;
    this.tx = Math.min(s - 4, Math.max(4, this.tx));
    this.tz = Math.min(s - 4, Math.max(4, this.tz));
  }

  apply() {
    const ty = Math.max(-0.9, groundHeight(this.terrain, this.tx, this.tz));
    const p = this.pitch;
    const c = this.camera;
    c.position.set(
      this.tx + Math.sin(this.yaw) * Math.cos(p) * this.dist,
      ty + Math.sin(p) * this.dist,
      this.tz + Math.cos(this.yaw) * Math.cos(p) * this.dist,
    );
    // Never dip below the hills.
    // …and stay above the treetops (≈5 tiles / 20 m).
    const under = groundHeight(this.terrain, c.position.x, c.position.z) + 6;
    if (c.position.y < under) c.position.y = under;
    c.lookAt(this.tx, ty + 0.3, this.tz);
  }
}
