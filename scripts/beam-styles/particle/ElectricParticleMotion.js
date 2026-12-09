/**
 * Shared electrical sprite placement on the canonical reflected path. Layer
 * settings own the look; this class has no material IDs, engine resources,
 * wall queries, shader programs, ticker registrations or Document writes.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

const TAU = Math.PI * 2;

export class ElectricParticleMotion extends BeamParticleMotion {
  /** Retain pooled sprite identities and cache geometry only for the current canonical path. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap(); this.nextSlot = 0;
    this.contactPath = null; this.planes = []; this.contacts = [];
  }

  /** Renew phase, animation, direction and drift rate while keeping the pooled slot identity. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    Object.assign(particle.beamState, { index: this.slots.get(particle),
      animation: Math.random() * this.textures.length, direction: Math.random() < 0.5 ? -1 : 1,
      driftRate: 0.8 + Math.random() * 0.4 });
    this.animate(particle, { offset: particle.beamState.animation }); particle.scale.set(this.scale(particle));
  }

  /** Install the first native pose before a generator exposes its random spawn-area position. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adapt visible density to path length and width without allocating an unbounded pool. */
  activeCount() {
    if (!this.path.totalLength) return 0;
    const spacing = finite(this.config.spacing, 1, 2000, 40) * this.widthScale;
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / spacing)));
  }

  /** Evaluate one travelling pulse in cumulative Scene pixels, continuing across reflections. */
  pulseAt(distance) {
    const phase = TAU * (distance - this.elapsed * finite(this.config.pulseSpeed, -800, 800, 0))
      / finite(this.config.waveLength, 25, 600, 140);
    return Math.pow(0.5 + 0.5 * Math.cos(phase), finite(this.config.pulseSharpness, 1, 10, 3));
  }

  /** Convert atlas cell width into uniform Scene scale; never stretch a sprite to the complete beam. */
  scale(particle) {
    const state = particle.beamState;
    if (!state) return 1;
    const reference = particle.texture?.orig?.width ?? particle.texture?.width ?? 1;
    return finite(this.config.spriteSize, 1, 256, 40) / Math.max(1, reference) * state.baseScale;
  }

  /** Animate, position and fit a sprite before applying its travelling brightness/dilation envelope. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config;
    this.animate(particle, { offset: particle.beamState.animation }); this.#geometry();
    let position, rotation, distance, planes = [], fit = 1;
    if (cfg.placement === "electric-source") {
      if (state.index > 0 || !this.path.segments.length) { this.#hide(particle, offsetX, offsetY); return; }
      position = this.path.points[0]; distance = 0;
      rotation = this.elapsed * finite(cfg.spinSpeed, -3, 3, 0.25);
    } else if (cfg.placement === "electric-contact") {
      const contact = this.contacts[state.index];
      if (!contact) { this.#hide(particle, offsetX, offsetY); return; }
      position = contact.point; distance = contact.distance;
      rotation = Math.atan2(contact.normal.y, contact.normal.x);
      // Contact frames have a cut-side anchor. Positive local X faces the
      // incident-side normal, so the quad does not extend behind its wall.
    } else {
      const count = this.activeCount();
      if (state.index >= count) { this.#hide(particle, offsetX, offsetY); return; }
      const speed = finite(cfg.speed, -1600, 1600, 0);
      distance = cfg.placement === "electric-strand" ? (state.index + 0.5) / count * this.path.totalLength + this.elapsed * speed
        : state.distance + (this.elapsed - state.spawnTime) * speed;
      const point = sampleBeamPath(this.path, distance);
      if (!point) { this.#hide(particle, offsetX, offsetY); return; }
      distance = point.progress * this.path.totalLength;
      planes = this.planes[point.segmentIndex];
      const theta = state.phase + this.elapsed * finite(cfg.driftSpeed, 0, 12, 2.2) * state.driftRate;
      let drift = (0.75 * Math.sin(theta) + 0.25 * Math.sin(theta * 1.73 + state.phase))
        * finite(cfg.driftRadius, 0, 24, 0) * this.widthScale;
      for (const plane of planes) {
        const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
        const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
        if (projection > 1e-8) drift = Math.max(drift, -clearance / projection);
        if (projection < -1e-8) drift = Math.min(drift, clearance / -projection);
      }
      position = { x: point.x + point.normal.x * drift, y: point.y + point.normal.y * drift };
      rotation = point.rotation + Math.sin(theta) * finite(cfg.tilt, 0, 0.7, 0);
      if (cfg.reverseAlternate && state.direction < 0) rotation += Math.PI;
    }
    const pulse = this.pulseAt(distance), strength = finite(cfg.pulseStrength, 0, 1, 0.6);
    const scale = this.scale(particle) * (1 + pulse * strength * finite(cfg.dilation, 0, 0.3, 0.08));
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scale, plane.normal);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX; particle.y = position.y - offsetY;
    particle.rotation = rotation; particle.scale.set(scale * Math.min(1, fit));
    const floor = finite(cfg.pulseFloor, 0, 1, 0.35);
    particle.alpha *= Math.min(1, fit * 4) * (1 - strength * (1 - floor) * (1 - pulse));
  }


  /** Reuse canonical planes and actual reflected/terminal wall hits until a new path arrives. */
  #geometry() {
    if (this.contactPath === this.path) return;
    this.contactPath = this.path;
    this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    let distance = 0;
    this.contacts = this.path.segments.flatMap((segment, index, segments) => {
      distance += segment.length;
      const hit = segment.collision;
      if (!hit?.wallId || hit.edgeType === "outerBounds" || (!hit.reflected && index !== segments.length - 1)) return [];
      return [{ point: segment.end, distance,
        normal: hit.surfaceNormal ?? { x: -segment.dx / segment.length, y: -segment.dy / segment.length } }];
    });
  }

  /** Park unused capacity as transparent degenerate sprites at a finite point within path bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX; particle.y = origin.y - offsetY;
    particle.rotation = 0; particle.alpha = 0; particle.scale.set(0);
  }
}

/** Bound artist/API numbers before they enter transforms or animation arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}
