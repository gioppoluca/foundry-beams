/**
 * Ice-owned flow on the canonical beam path. A narrow axial strip anchors the
 * effect; wisps and independently spinning crystals orbit it in projected 2D.
 * Both particle backends use this class. It never allocates a shader or traces walls.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class IceParticleMotion extends BeamParticleMotion {
  /** Keep stable identities across pool recycling and cache contact planes per path object. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap();
    this.nextSlot = 0;
    this.contactPath = null;
    this.planes = [];
  }

  /** Keep only the pool identity; every birth gets a new orbit, speed, spin and crystal form. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    Object.assign(particle.beamState, { index: this.slots.get(particle),
      direction: Math.random() < 0.5 ? -1 : 1, rate: 0.8 + Math.random() * 0.55,
      radius: 0.65 + Math.random() * 0.35, speed: 0.8 + Math.random() * 0.4,
      spin: 0.7 + Math.random() * 0.6 });
    this.animate(particle, { offset: particle.beamState.phase });
    particle.scale.set(this.scale(particle));
  }

  /** Install a native generator's first pose immediately, avoiding a flash at its spawn-area origin. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adapt visible occupancy to path length and beam width without reallocating the bounded pools. */
  activeCount() {
    const spacing = finite(this.config.spacing, 1, 2000, 60) * this.widthScale;
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / spacing)));
  }

  /** Convert atlas cell pixels into scene pixels; native callbacks can call this before spawn. */
  scale(particle) {
    const state = particle.beamState;
    if (!state) return 1;
    const reference = particle.texture?.orig?.width ?? particle.texture?.width ?? 1;
    const pulse = 1 + Math.sin(this.elapsed * 2.3 + state.phase) * finite(this.config.pulseAmount, 0, 0.25, 0);
    return finite(this.config.spriteSize, 1, 256, 16) / reference * state.baseScale * pulse;
  }

  /** Advance along the reflected path, add smooth counter-rotating flow and fit the quad before contact planes. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config, count = this.activeCount();
    if (state.index >= count || !this.path.totalLength) { this.#hide(particle, offsetX, offsetY); return; }
    this.animate(particle, { offset: particle.beamState.phase });
    const axis = cfg.placement === "axis", crystal = cfg.placement === "crystal";
    const time = this.elapsed, phase = state.phase;
    const theta = phase + time * finite(cfg.orbitSpeed, 0, 12, 2) * state.rate * state.direction
      + Math.sin(time * 0.73 + phase) * 0.35;
    const depth = (1 + Math.cos(theta)) / 2;
    const sway = axis ? 0 : Math.sin(time * 1.31 + phase) * finite(cfg.axialSway, 0, 40, 4) * this.widthScale;
    const speed = finite(cfg.speed, -2000, 2000, 150);
    const distance = (axis ? (state.index + 0.5) / count * this.path.totalLength + time * speed
      : state.distance + (time - state.spawnTime) * speed * state.speed) + sway;
    const point = sampleBeamPath(this.path, distance);
    if (!point) { this.#hide(particle, offsetX, offsetY); return; }
    const planes = this.#segmentPlanes(point.segmentIndex);
    let orbit = axis ? 0 : (Math.sin(theta) * 0.72 + Math.sin(theta * 1.73 + phase) * 0.28)
      * finite(cfg.orbitRadius, 0, 50, 5) * state.radius * this.widthScale;
    // Grazing reflections can leave very little lateral clearance. Constrain
    // the center before fitting the actual quad, so no sprite crosses a wall.
    for (const plane of planes) {
      const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
      const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
      if (projection > 1e-8) orbit = Math.max(orbit, -clearance / projection);
      if (projection < -1e-8) orbit = Math.min(orbit, clearance / -projection);
    }
    const position = { x: point.x + point.normal.x * orbit, y: point.y + point.normal.y * orbit };
    const rotation = point.rotation + (axis ? 0 : crystal
      ? phase + time * finite(cfg.spinSpeed, 0, 12, 2) * state.spin * state.direction + Math.sin(theta * 0.7) * 0.3
      : Math.sin(theta) * finite(cfg.tilt, 0, 0.5, 0.12));
    const base = this.scale(particle) * (axis ? 1 : 0.78 + depth * 0.22);
    let scaleX = base, scaleY = base, fit = 1;
    if (axis) {
      const reference = particle.texture.orig?.width ?? particle.texture.width;
      // Keep short filament sprites overlapping even when a long path reaches
      // the pool limit. Only their length grows; the axial thickness stays fixed.
      scaleX = Math.max(base, this.path.totalLength / count / (reference * 0.6));
    }
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scaleX, plane.normal, scaleY);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX;
    particle.y = position.y - offsetY;
    particle.rotation = rotation;
    particle.scale.set(scaleX * Math.min(1, fit), scaleY * Math.min(1, fit));
    const glint = Math.pow(Math.max(0, Math.sin(time * 7 + phase)), 8);
    particle.alpha *= Math.min(1, fit * 4) * (axis ? 0.97 + 0.03 * glint : (0.6 + depth * 0.4) * (0.85 + glint * 0.15));
  }


  /** Reuse contact metadata until movement supplies a new canonical path; never recalculate intersections here. */
  #segmentPlanes(index) {
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    }
    return this.planes[index];
  }

  /** Park spare pool slots at a degenerate, transparent pose inside the path's bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX;
    particle.y = origin.y - offsetY;
    particle.rotation = 0;
    particle.alpha = 0;
    particle.scale.set(0);
  }
}

/** Keep material numbers finite before they reach particle transforms or animation arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
