/** Radiant-owned light and glint placement; both backends consume the same reflected-path motion. */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class RadiantParticleMotion extends BeamParticleMotion {
  /** Keep pool identities and cache contact planes; birth-specific samples belong to the base motion. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap(); this.nextSlot = 0;
    this.contactPath = null; this.planes = [];
  }

  /** Preserve only the slot so each new mote or glint keeps fresh distance, phase, frame and size samples. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    particle.beamState.index = this.slots.get(particle);
  }

  /** Install the initial native pose before a generator's random spawn-area location can flash. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adapt visible occupancy while keeping allocation independent of path length. */
  activeCount() {
    if (!this.path.totalLength) return 0;
    if (this.config.placement === "radiant-source") return Math.min(1, this.config.count);
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength
      / (finite(this.config.spacing, 1, 2000, 60) * this.widthScale))));
  }

  /** Use uniform artwork scale, independent of the complete path length. */
  scale(particle) {
    if (!particle.beamState) return 1;
    return finite(this.config.spriteSize, 1, 256, 24)
      / Math.max(1, particle.texture?.orig?.width ?? particle.texture?.width ?? 1) * particle.beamState.baseScale;
  }

  /** Draw a steady axial stroke, gently drifting motes or small twinkles, fitted to canonical wall planes. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config, count = this.activeCount();
    if (state.index >= count) { this.#hide(particle, offsetX, offsetY); return; }
    this.animate(particle);
    let position, rotation = 0, planes = [], alpha = 1;
    if (cfg.placement === "radiant-source") {
      position = this.path.points[0]; rotation = this.elapsed * 0.08;
      alpha = 0.92 + 0.08 * Math.sin(this.elapsed * 2.3);
    } else {
      const speed = finite(cfg.speed, -800, 800, 0);
      const distance = cfg.placement === "radiant-light" ? (state.index + 0.5) / count * this.path.totalLength + this.elapsed * speed
        : state.distance + (this.elapsed - state.spawnTime) * speed;
      const point = sampleBeamPath(this.path, distance);
      if (!point) { this.#hide(particle, offsetX, offsetY); return; }
      if (this.contactPath !== this.path) {
        this.contactPath = this.path;
        this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
      }
      planes = this.planes[point.segmentIndex];
      let drift = Math.sin(this.elapsed * 1.7 + state.phase) * finite(cfg.driftRadius, 0, 12, 0) * this.widthScale;
      for (const plane of planes) {
        const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
        const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
        if (projection > 1e-8) drift = Math.max(drift, -clearance / projection);
        if (projection < -1e-8) drift = Math.min(drift, clearance / -projection);
      }
      position = { x: point.x + point.normal.x * drift, y: point.y + point.normal.y * drift };
      rotation = cfg.placement === "radiant-light" ? point.rotation : state.phase + this.elapsed * 0.12;
      if (cfg.placement === "radiant-spark") alpha = 0.15 + 0.85 * Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * 5 + state.phase), 4);
      if (cfg.placement === "radiant-mote") alpha = 0.65 + 0.35 * Math.sin(this.elapsed * 1.3 + state.phase);
    }
    const scale = this.scale(particle); let fit = 1;
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scale, plane.normal);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX; particle.y = position.y - offsetY;
    particle.rotation = rotation; particle.scale.set(scale * Math.min(1, fit));
    particle.alpha *= alpha * Math.min(1, fit * 4);
  }


  /** Keep spare slots and empty paths transparent at a finite point inside the current bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX; particle.y = origin.y - offsetY;
    particle.rotation = 0; particle.alpha = 0; particle.scale.set(0);
  }
}

/** Keep material/API overrides finite before they reach transforms and frame arithmetic. */
function finite(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
