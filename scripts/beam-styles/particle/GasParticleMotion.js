/**
 * Confined vapor on the canonical reflected path. The faint guide stays on its
 * axis; smoke rolls inside a narrow width-scaled band. Both engines use this
 * motion without running another collision calculation.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class GasParticleMotion extends BeamParticleMotion {
  /** Keep slot identities stable across recycling and cache the current path's contact planes. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap();
    this.nextSlot = 0;
    this.contactPath = null;
    this.planes = [];
  }

  /** Retain the pool slot while renewing phase, starting distance, size and flow rate at each birth. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    Object.assign(particle.beamState, { index: this.slots.get(particle),
      rate: 0.8 + Math.random() * 0.4, speed: 0.9 + Math.random() * 0.2 });
    this.animate(particle, { offset: particle.beamState.phase });
    particle.scale.set(this.scale(particle));
  }

  /** Install the first native pose immediately instead of exposing its random spawn-area position. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adapt occupancy to path length while keeping a fixed, bounded allocation in either engine. */
  activeCount() {
    const spacing = finite(this.config.spacing, 1, 2000, 40) * this.widthScale;
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / spacing)));
  }

  /** Convert atlas-cell width to scene units, with gentle breathing instead of unbounded growth. */
  scale(particle) {
    const state = particle.beamState;
    if (!state) return 1;
    const reference = particle.texture?.orig?.width ?? particle.texture?.width ?? 1;
    const pulse = 1 + Math.sin(this.elapsed * 1.7 + state.phase) * finite(this.config.pulseAmount, 0, 0.25, 0);
    return finite(this.config.spriteSize, 1, 256, 32) / reference * state.baseScale * pulse;
  }

  /** Advance a smooth stream and fit the visible quad to the segment's incident-side contact planes. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config, count = this.activeCount();
    if (state.index >= count || !this.path.totalLength) { this.#hide(particle, offsetX, offsetY); return; }
    this.animate(particle, { offset: particle.beamState.phase });
    const guide = cfg.placement === "gas-guide", time = this.elapsed;
    const phase = state.phase + time * finite(cfg.rollSpeed, 0, 8, 1) * state.rate;
    const speed = finite(cfg.speed, -2000, 2000, 100);
    const distance = guide ? (state.index + 0.5) / count * this.path.totalLength + time * speed
      : state.distance + (time - state.spawnTime) * speed * state.speed;
    const point = sampleBeamPath(this.path, distance);
    if (!point) { this.#hide(particle, offsetX, offsetY); return; }
    const planes = this.#segmentPlanes(point.segmentIndex);
    let drift = guide ? 0 : (Math.sin(phase) * 0.75 + Math.sin(phase * 1.61 + state.phase) * 0.25)
      * finite(cfg.driftRadius, 0, 20, 2) * this.widthScale;
    for (const plane of planes) {
      const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
      const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
      if (projection > 1e-8) drift = Math.max(drift, -clearance / projection);
      if (projection < -1e-8) drift = Math.min(drift, clearance / -projection);
    }
    const position = { x: point.x + point.normal.x * drift, y: point.y + point.normal.y * drift };
    const rotation = point.rotation + (guide ? 0 : Math.sin(phase * 0.7) * finite(cfg.tilt, 0, 0.6, 0.15));
    let scaleX = this.scale(particle), scaleY = scaleX, fit = 1;
    if (guide) {
      const trim = particle.texture.trim ?? particle.texture.orig ?? particle.texture;
      // Frames must not widen the guide. Only longitudinal overlap grows when
      // a very long path reaches the pool limit; axial thickness stays fixed.
      scaleY = finite(cfg.thickness, 0.2, 8, 1.8) * this.widthScale / Math.max(1, trim.height);
      scaleX = Math.max(scaleX, this.path.totalLength / count * 1.12 / Math.max(1, trim.width));
    }
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scaleX, plane.normal, scaleY);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX;
    particle.y = position.y - offsetY;
    particle.rotation = rotation;
    particle.scale.set(scaleX * Math.min(1, fit), scaleY * Math.min(1, fit));
    const edgeDistance = Math.min(point.progress, 1 - point.progress) * this.path.totalLength;
    const edgeFade = guide ? 1 : Math.min(1, edgeDistance / Math.min(18 * this.widthScale, this.path.totalLength / 4));
    particle.alpha *= Math.min(1, fit * 4) * edgeFade * (guide ? 1 : 0.82 + Math.sin(phase) * 0.12);
  }


  /** Reuse canonical contact metadata until movement supplies another path object. */
  #segmentPlanes(index) {
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    }
    return this.planes[index];
  }

  /** Park unused slots transparently at the origin so neither engine draws spare sprites. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX;
    particle.y = origin.y - offsetY;
    particle.rotation = 0;
    particle.alpha = 0;
    particle.scale.set(0);
  }
}

/** Keep configurable material numbers finite and within useful drawing limits. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
