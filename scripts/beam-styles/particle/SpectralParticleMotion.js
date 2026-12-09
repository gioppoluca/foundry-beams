/** Material-owned projected orbits; both backends consume the same birth, clock and contact fitting. */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class SpectralParticleMotion extends BeamParticleMotion {
  /** Keep stable pool identities; cache shared contact planes only until the canonical path changes. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap(); this.nextSlot = 0;
    this.contactPath = null; this.planes = [];
  }

  /** Renew position, anatomy, size and orbit at every birth, including reuse of an existing pool object. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    const amount = finite(this.config.variation, 0, 1, 1);
    Object.assign(particle.beamState, {
      index: this.slots.get(particle), choice: Math.random(),
      rate: 1 + (Math.random() * 0.8 - 0.4) * amount,
      radius: 1 + (Math.random() * 0.65 - 0.35) * amount,
      travel: 1 + (Math.random() * 0.70 - 0.35) * amount,
      size: 1 + (Math.random() * 0.85 - 0.4) * amount,
      flutter: 1 + (Math.random() * 0.5 - 0.25) * amount,
      direction: Math.random() < 0.5 ? -1 : 1
    });
    this.animate(particle, { time: this.elapsed * particle.beamState.flutter, choice: particle.beamState.choice });
    particle.scale.set(this.scale(particle));
  }

  /** Set the first native pose immediately instead of briefly displaying the generator's spawn-area position. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adjust occupancy to physical path length while preserving fixed allocation limits and irregular soul spacing. */
  activeCount() {
    if (!this.path.totalLength) return 0;
    const spacing = finite(this.config.spacing, 1, 2000, 80) * this.widthScale;
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / spacing)));
  }

  /** Convert untrimmed atlas width to Scene pixels, retaining each birth's independent size choice. */
  scale(particle) {
    const state = particle.beamState;
    if (!state) return 1;
    const reference = Math.max(1, particle.texture?.orig?.width ?? particle.texture?.width ?? 1);
    return finite(this.config.spriteSize, 1, 256, 48) / reference * state.baseScale * state.size;
  }

  /** Move along reflected segments, project each orbit and align the flowing face/veil with its local trajectory. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config, count = this.activeCount();
    if (!state || state.index >= count) { this.#hide(particle, offsetX, offsetY); return; }
    const thread = cfg.placement === "spectral-thread", soul = cfg.placement === "spectral-soul";
    const age = this.elapsed - state.spawnTime;
    this.animate(particle, { time: this.elapsed * state.flutter, choice: state.choice, offset: state.phase });
    const speed = finite(cfg.speed, -800, 800, 130) * (thread ? 1 : state.travel);
    const distance = thread ? (state.index + 0.5) / count * this.path.totalLength + this.elapsed * speed
      : state.distance + age * speed;
    const point = sampleBeamPath(this.path, distance);
    if (!point) { this.#hide(particle, offsetX, offsetY); return; }
    const angularSpeed = finite(cfg.orbitSpeed, 0, 8, 2) * state.rate * state.direction;
    const theta = state.phase + age * angularSpeed;
    const depth = (1 + Math.cos(theta)) * 0.5;
    const radius = finite(cfg.orbitRadius, 0, 100, 16) * state.radius * this.widthScale;
    let orbit = thread ? 0 : radius * (0.82 * Math.sin(theta) + 0.18 * Math.sin(theta * 1.7 + state.phase));
    const lateralSpeed = thread ? 0 : radius * angularSpeed
      * (0.82 * Math.cos(theta) + 0.306 * Math.cos(theta * 1.7 + state.phase));
    const planes = this.#segmentPlanes(point.segmentIndex);
    // A wide orbit can approach a mirror obliquely. Keep the center on the
    // permitted side before fitting the complete current sprite frame.
    for (const plane of planes) {
      const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
      const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
      if (projection > 1e-8) orbit = Math.max(orbit, -clearance / projection);
      if (projection < -1e-8) orbit = Math.min(orbit, clearance / -projection);
    }
    const position = { x: point.x + point.normal.x * orbit, y: point.y + point.normal.y * orbit };
    const rotation = point.rotation + (speed < 0 ? Math.PI : 0)
      + (thread ? 0 : Math.atan2(lateralSpeed, Math.abs(speed) + 24) * (speed < 0 ? -0.72 : 0.72));
    const base = this.scale(particle) * (thread ? 1 : 0.68 + 0.32 * depth);
    let scaleX = base, scaleY = thread ? base * 0.35 : base, fit = 1;
    if (thread) {
      const reference = Math.max(1, particle.texture?.orig?.width ?? particle.texture?.width ?? 1);
      // Only the anonymous mist strand may bridge a saturated long-path pool.
      // Recognizable faces retain their authored proportions at every length.
      scaleX = Math.max(base, this.path.totalLength / count / (reference * 0.58));
    }
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scaleX, plane.normal, scaleY);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX; particle.y = position.y - offsetY;
    particle.rotation = rotation; particle.scale.set(scaleX * Math.min(1, fit), scaleY * Math.min(1, fit));
    const edge = Math.min(this.path.totalLength * 0.22, finite(cfg.spriteSize, 1, 256, 48) * this.widthScale * 0.65);
    const along = point.progress * this.path.totalLength;
    const endFade = thread ? 1 : smooth(along / Math.max(1, edge))
      * smooth((this.path.totalLength - along) / Math.max(1, edge));
    // Depth is a 2D cue, not a separate Foundry elevation: every sprite retains
    // the emitter's native Level/Surface composition. Faces use NORMAL blending.
    particle.alpha *= Math.min(1, fit * 4) * endFade * (thread ? 1 : soul ? 0.58 + 0.42 * depth : 0.35 + 0.65 * depth);
  }

  /** Reuse the canonical contact helpers; replace cached planes when a pose update supplies a new path. */
  #segmentPlanes(index) {
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    }
    return this.planes[index];
  }

  /** Park unused pool slots at a finite transparent pose inside the current Scene path bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX; particle.y = origin.y - offsetY;
    particle.rotation = 0; particle.alpha = 0; particle.scale.set(0);
  }
}

/** Bound API overrides before they reach particle transforms or orbital arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

/** Smoothly fade the wrap between the source and terminal without changing the canonical collision path. */
function smooth(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
