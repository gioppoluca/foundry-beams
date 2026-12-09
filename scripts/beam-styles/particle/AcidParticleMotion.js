/**
 * Acid-owned liquid/vapor motion and paired projected spray. The two engines
 * call this same motion contract; a shared timeline connects each airborne
 * droplet to its short ground reaction without creating more display objects.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";
import { AcidSprayTimeline } from "./AcidSprayTimeline.js";

export class AcidParticleMotion extends BeamParticleMotion {
  /** Bind one layer to stable slots and, for paired roles, this backend instance's shared spray timeline. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap();
    this.nextSlot = 0;
    this.contactPath = null;
    this.planes = [];
    if (["acid-drop", "acid-ground"].includes(this.config.placement)) {
      const shared = context.shared ?? {};
      this.spray = shared.acidSpray ??= new AcidSprayTimeline({ config: this.config.spray, widthScale: this.widthScale });
    }
  }

  /** Keep slot identity while ordinary stream/vapor particles renew their base birth samples and flow rate. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    Object.assign(particle.beamState, { index: this.slots.get(particle), rate: 0.8 + Math.random() * 0.4 });
    this.animate(particle, { progress: 0, offset: 0 });
    particle.scale.set(this.scale(particle));
  }

  /** Hide waiting drops/reactions and place continuous layers immediately during native spawn. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Use fixed pool capacities with path-based occupancy; both spray roles share the same schedule. */
  activeCount() {
    return this.spray ? Math.min(this.config.count, this.spray.activeCount(this.path))
      : Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength
        / (finite(this.config.spacing, 1, 2000, 40) * this.widthScale))));
  }

  /** Convert atlas-cell width to scene pixels; paired roles apply their phase-specific scale later. */
  scale(particle) {
    const state = particle.beamState;
    if (!state) return 1;
    const reference = particle.texture?.orig?.width ?? particle.texture?.width ?? 1;
    const pulse = 1 + Math.sin(this.elapsed * 1.9 + state.phase) * finite(this.config.pulseAmount, 0, 0.25, 0);
    return finite(this.config.spriteSize, 1, 256, 24) / reference * state.baseScale * pulse;
  }

  /** Dispatch only material roles; no engine-specific timing, world writes or collision tests occur here. */
  update(particle, offsetX = 0, offsetY = 0) {
    const state = particle.beamState;
    if (state.index >= this.activeCount() || !this.path.totalLength) { this.#hide(particle, offsetX, offsetY); return; }
    if (this.spray) this.#updateSpray(particle, offsetX, offsetY);
    else this.#updateFlow(particle, offsetX, offsetY);
  }

  /** Keep a wet stream on-axis and roll small vapor wisps close to the current canonical path. */
  #updateFlow(particle, offsetX, offsetY) {
    const state = particle.beamState, cfg = this.config, count = this.activeCount();
    const stream = cfg.placement === "acid-stream", phase = state.phase + this.elapsed * state.rate;
    this.animate(particle, { offset: state.phase });
    const speed = finite(cfg.speed, -2000, 2000, 100);
    const distance = stream ? (state.index + 0.5) / count * this.path.totalLength + this.elapsed * speed
      : state.distance + (this.elapsed - state.spawnTime) * speed;
    const point = sampleBeamPath(this.path, distance);
    if (!point) { this.#hide(particle, offsetX, offsetY); return; }
    const planes = this.#segmentPlanes(point.segmentIndex);
    let drift = stream ? 0 : (Math.sin(phase) * 0.75 + Math.sin(phase * 1.63) * 0.25)
      * finite(cfg.driftRadius, 0, 20, 2.2) * this.widthScale;
    for (const plane of planes) {
      const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
      const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
      if (projection > 1e-8) drift = Math.max(drift, -clearance / projection);
      if (projection < -1e-8) drift = Math.min(drift, clearance / -projection);
    }
    const position = { x: point.x + point.normal.x * drift, y: point.y + point.normal.y * drift };
    const rotation = point.rotation + (stream ? 0 : Math.sin(phase) * finite(cfg.tilt, 0, 0.6, 0.15));
    let scaleX = this.scale(particle), scaleY = scaleX;
    if (stream) {
      const trim = particle.texture.trim ?? particle.texture.orig ?? particle.texture;
      scaleY = finite(cfg.thickness, 0.2, 12, 3.2) * this.widthScale / Math.max(1, trim.height);
      scaleX = Math.max(scaleX, this.path.totalLength / count * 1.12 / Math.max(1, trim.width));
    }
    this.#paint(particle, position, rotation, scaleX, scaleY, planes, offsetX, offsetY);
  }

  /** Render flight and reaction as exclusive stages of the same frozen per-slot birth plan. */
  #updateSpray(particle, offsetX, offsetY) {
    const state = particle.beamState, sample = this.spray.sample(state.index, this.elapsed, this.path);
    const drop = this.config.placement === "acid-drop";
    if (sample.stage !== (drop ? "drop" : "ground")) { this.#hide(particle, offsetX, offsetY); return; }
    const { plan } = sample;
    if (drop) {
      const progress = sample.flightProgress;
      this.animate(particle, { progress });
      const position = this.spray.position(plan, progress);
      const rotation = Math.atan2(plan.delta.y - 4 * plan.arcHeight * (1 - 2 * progress), plan.delta.x);
      const scale = this.scale(particle) * plan.scale * (0.9 + Math.sin(progress * Math.PI) * 0.1);
      particle.alpha *= Math.min(1, progress / 0.08);
      this.#paint(particle, position, rotation, scale, scale, plan.planes, offsetX, offsetY);
    } else {
      const progress = sample.puffProgress;
      this.animate(particle, { progress });
      const scale = this.scale(particle) * plan.scale * (0.45 + progress * 1.05);
      // Ground anchors keep the contact point fixed while the artwork billows
      // upward and fades. There is no persistent decal or ambient emitter.
      particle.alpha *= Math.min(1, progress / 0.08) * Math.pow(1 - progress, 1.25);
      this.#paint(particle, plan.landing, 0, scale, scale, plan.planes, offsetX, offsetY);
    }
  }

  /** Fit the actual trimmed, rotated quad to its canonical contact planes before applying engine-local offsets. */
  #paint(particle, position, rotation, scaleX, scaleY, planes, offsetX, offsetY) {
    let fit = 1;
    for (const plane of planes) {
      const support = -minimumProjection(particle, rotation, scaleX, plane.normal, scaleY);
      if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
    }
    particle.x = position.x - offsetX;
    particle.y = position.y - offsetY;
    particle.rotation = rotation;
    particle.scale.set(scaleX * fit, scaleY * fit);
    particle.alpha *= Math.min(1, fit * 4);
  }

  /** Reuse contact planes until the continuous stream receives a new canonical path. */
  #segmentPlanes(index) {
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.planes = this.path.segments.map(segment => segmentPlanes(this.path, segment));
    }
    return this.planes[index];
  }

  /** Keep waiting, idle and spare slots transparent with finite coordinates inside the source bounds. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX;
    particle.y = origin.y - offsetY;
    particle.rotation = 0;
    particle.alpha = 0;
    particle.scale.set(0);
  }
}

/** Keep artistic motion parameters finite before they reach transforms or frame arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
