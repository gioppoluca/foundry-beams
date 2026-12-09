/**
 * Ground-plane motion for a zenith camera. Stone crowns grow around centered
 * irregular stations; individual hands root on either beam edge and claw along
 * its outward normal. A slot keeps its layout only through one visible cycle;
 * the next birth selects a fresh position, scale, offset and shape. Every role
 * reads the same seeded cycle plan and canonical path.
 * The motion owns no engine, shader, mask, wall query or Document lifecycle.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class GroundParticleMotion extends BeamParticleMotion {
  /** Preserve pool slot identities and cache incident planes until the canonical path changes. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap(); this.nextSlot = 0;
    this.seed = seedFrom(this.config.layoutSeed ?? ""); this.stations = [];
    this.contactPath = null; this.planes = [];
  }

  /** Keep the logical slot when an engine recycles a sprite; the material clock owns its visible births. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    particle.beamState.index = this.slots.get(particle);
  }

  /** Install the first native pose before the generator's sampled spawn location is displayed. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Count individual roots; the material's lateral density preserves two hands per nominal spacing. */
  stationCount() {
    if (!this.path.totalLength || !this.config.count) return 0;
    // Ray lengths can land just above an exact interval through roundoff.
    // Exclude that empty trailing cell: sampling its endpoint would wrap to
    // the emitter in sampleBeamPath, which treats distance as cyclic.
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / this.#stride() - 1e-10)));
  }

  /** Each active slot owns one body or one detail, never an automatically opposed partner. */
  activeCount() {
    return this.stationCount();
  }

  /**
   * Sample independent attributes once per logical birth, using the beam ID,
   * slot and cycle as the seed. Timing uses the interval's center rather than
   * its randomized location: choosing a new position must not change the cycle
   * that selected it. Every role therefore renews the same plan at rest, not
   * during a visible pose or an unrelated backend lifetime recycle.
   */
  stationAt(index) {
    const stride = this.#stride(), start = index * stride;
    const extent = Math.max(0, Math.min(stride, this.path.totalLength - start));
    const timingDistance = start + extent * 0.5, phase = this.phaseAt(timingDistance);
    if (this.stations[index]?.cycle !== phase.cycle) {
      const cycle = phase.cycle;
      const side = index === 1 ? 1 - Math.floor(random(this.seed, 0, 2, cycle) * 2)
        : Math.floor(random(this.seed, index, 2, cycle) * 2);
      this.stations[index] = {
        cycle,
        fraction: 0.5 + (random(this.seed, index, 0, cycle) - 0.5) * finite(this.config.positionJitter, 0, 0.9, 0.8),
        scaleFactor: 1 + (random(this.seed, index, 1, cycle) * 2 - 1) * finite(this.config.sizeVariation, 0, 0.45, 0.28),
        sideIndex: side, rake: random(this.seed, index, 3, cycle) * 2 - 1,
        artwork: random(this.seed, index, 4, cycle), rotation: random(this.seed, index, 5, cycle),
        lateral: random(this.seed, index, 6, cycle) * 2 - 1,
        gapFactor: 0.25 + random(this.seed, index, 7, cycle) * 1.5
      };
    }
    const station = this.stations[index];
    station.distance = start + station.fraction * extent;
    station.timingDistance = timingDistance;
    return station;
  }

  /** Keep ordinary spacing anchored at the origin, expanding it only to cover paths beyond the shared pool cap. */
  #stride() {
    const density = finite(this.config.layoutDensity, 1, 2, this.config.layout === "scattered-sides" ? 2 : 1);
    return Math.max(finite(this.config.stationSpacing, 24, 240, 64) * this.widthScale / density,
      this.path.totalLength / finite(this.config.layoutCapacity, 1, 64, 64));
  }

  /** Propagate emergence and retreat along cumulative distance; zero propagation synchronizes stations. */
  phaseAt(distance) {
    const cycle = finite(this.config.cycleSeconds, 1, 8, 3.2), speed = finite(this.config.propagationSpeed, 0, 600, 180);
    const time = this.elapsed - (speed > 0 ? distance / speed : 0);
    const generation = Math.floor(time / cycle), phase = time / cycle - generation;
    const emergence = phase < 0.24 ? smooth(phase / 0.24) : phase < 0.62 ? 1
      : phase < 0.84 ? 1 - smooth((phase - 0.62) / 0.22) : 0;
    const burst = phase < 0.36 ? phase / 0.36 : phase >= 0.62 && phase < 0.94 ? (phase - 0.62) / 0.32 : null;
    return { cycle: generation, phase, emergence, holdProgress: phase >= 0.24 && phase < 0.62 ? (phase - 0.24) / 0.38 : null, burst, envelope: burst === null ? 0 : Math.sin(Math.PI * burst) };
  }

  /** Use an actual footprint/reach reference for bodies and ordinary uniform scale for detail sprites. */
  scale(particle) {
    if (!particle.beamState) return 1;
    const body = this.config.placement === "ground-body";
    const size = body ? this.config.layout === "scattered-sides" ? this.config.clawReach : this.config.bodySize : this.config.spriteSize;
    return finite(size, 1, 256, 36) / Math.max(1, particle.texture?.orig?.width ?? particle.texture?.width ?? 1)
      * particle.beamState.baseScale * this.stationAt(particle.beamState.index).scaleFactor;
  }

  /** Position one top-down role, select its phase artwork and fit the sampled quad to known wall planes. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState, cfg = this.config, lateral = cfg.layout === "scattered-sides";
    if (state.index >= this.stationCount()) { this.#hide(particle, offsetX, offsetY); return; }
    const station = this.stationAt(state.index), sideIndex = station.sideIndex, side = sideIndex ? 1 : -1;
    const distance = station.distance;
    const point = sampleBeamPath(this.path, distance), phase = this.phaseAt(station.timingDistance);
    if (!point) { this.#hide(particle, offsetX, offsetY); return; }
    const shift = lateral ? side * (finite(cfg.beamHalfWidth, 0, 10000, 4)
      + finite(cfg.sideOffset, 0, 24, 2) * station.gapFactor * this.widthScale)
      : station.lateral * finite(cfg.scatterRadius, 0, 24, 0) * this.widthScale;
    const position = { x: point.x + point.normal.x * shift, y: point.y + point.normal.y * shift };
    const outward = lateral ? Math.atan2(point.normal.y * side, point.normal.x * side) : point.rotation + station.rotation * Math.PI * 2;
    const angleLimit = finite(cfg.angleSpread, 0, 15, 15) * Math.PI / 180;
    let animation, alpha = 1, rotation = outward + (lateral ? station.rake * angleLimit * 0.8 : 0), size = 1;
    if (cfg.placement === "ground-body") {
      if (phase.emergence <= 0) { this.#hide(particle, offsetX, offsetY); return; }
      animation = { choice: station.artwork, side: sideIndex, progress: phase.emergence, holdProgress: phase.holdProgress };
      alpha = Math.min(1, phase.emergence * 8);
      if (lateral) {
        // Reserve 80% of the angle for the fixed rake and 20% for the grip
        // sweep. Their sum can never exceed the material's 15-degree limit.
        rotation += Math.sin((phase.phase - 0.24) / 0.38 * Math.PI * 4 + station.rotation * Math.PI * 2)
          * angleLimit * 0.2 * phase.emergence;
      } else size = 0.72 + phase.emergence * 0.28;
    } else if (cfg.placement === "ground-mark") {
      animation = { choice: station.artwork };
      // Cracks must disappear too before their next root is chosen. Leaving
      // a faint mark through rest would reveal the relocation at rebirth.
      alpha = (0.2 + 0.8 * phase.emergence) * smooth(Math.min(1, phase.phase / 0.08))
        * (1 - smooth(Math.min(1, Math.max(0, (phase.phase - 0.84) / 0.1))));
    } else {
      if (phase.burst === null || phase.envelope <= 0) { this.#hide(particle, offsetX, offsetY); return; }
      animation = cfg.placement === "ground-haze" ? { progress: phase.burst } : { choice: station.rotation };
      alpha = phase.envelope;
      if (cfg.placement === "ground-haze") {
        // Zenith dust spreads in the map plane rather than rising toward
        // screen-up, which would reintroduce the former side-view projection.
        size = 0.75 + phase.burst * 0.45;
      } else {
        const theta = station.rotation * Math.PI * 2 + point.rotation;
        const travel = finite(cfg.travel, 0, 24, 12) * phase.burst * this.widthScale;
        position.x += Math.cos(theta) * travel; position.y += Math.sin(theta) * travel;
        rotation = theta + phase.burst * 1.4;
      }
    }
    this.animate(particle, animation);
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    }
    const scale = this.scale(particle) * size; let fit = 1;
    for (const plane of this.planes[point.segmentIndex]) {
      const clearance = dotDifference(position, plane.point, plane.normal);
      if (clearance < 0) { this.#hide(particle, offsetX, offsetY); return; }
      const support = -minimumProjection(particle, rotation, scale, plane.normal);
      if (support > 0) fit = Math.min(fit, clearance / support);
    }
    particle.x = position.x - offsetX; particle.y = position.y - offsetY;
    particle.rotation = rotation; particle.scale.set(scale * Math.min(1, fit));
    particle.alpha *= alpha * Math.min(1, fit * 4);
  }

  /** Park idle phases and excess pool capacity transparently inside the current path bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX; particle.y = origin.y - offsetY;
    particle.rotation = 0; particle.alpha = 0; particle.scale.set(0);
  }
}

/** Ease only the emergence envelope; body anatomy is supplied by the dedicated top-down poses. */
function smooth(t) { return t * t * (3 - 2 * t); }
/** Bound configurable values before they enter station, scale and cycle arithmetic. */
function finite(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Hash the stable material/beam identifier without depending on position, time or local random state. */
function seedFrom(value) {
  let seed = 2166136261;
  for (const character of String(value)) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  return seed >>> 0;
}

/** Independent slot/cycle channels vary each birth without local engine randomness or per-frame jitter. */
function random(seed, index, channel, cycle) {
  let value = seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca6b)
    ^ Math.imul(cycle + 1, 0x27d4eb2d);
  value = Math.imul(value ^ value >>> 16, 0x7feb352d);
  value = Math.imul(value ^ value >>> 15, 0x846ca68b);
  return ((value ^ value >>> 16) >>> 0) / 4294967296;
}
