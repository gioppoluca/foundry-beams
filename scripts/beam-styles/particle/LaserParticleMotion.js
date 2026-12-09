/**
 * Material-owned sprite placement for both particle engines. The shared path
 * supplies all geometry. This class animates real pooled sprites; it does not
 * create shaders, test walls, write Documents or own engine lifecycle.
 */
import { BeamParticleMotion } from "../../rendering/particle/BeamParticleMotion.js";
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, minimumProjection, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class LaserParticleMotion extends BeamParticleMotion {
  /** Keep pool slot identities while allowing fresh animation and travel samples on each birth. */
  constructor(context) {
    super(context);
    this.slots = new WeakMap();
    this.nextSlot = 0;
    this.contactPath = null;
    this.contacts = [];
  }

  /** Renew the base motion's random distance, phase, frame and scale; retain only the laser slot identity. */
  spawn(particle) {
    super.spawn(particle);
    if (!this.slots.has(particle)) this.slots.set(particle, this.nextSlot++);
    particle.beamState.slot = this.slots.get(particle);
    particle.beamState.speed = finite(this.config.speed, -2000, 2000, 0) * (0.75 + Math.random() * 0.5);
    this.animate(particle);
    particle.scale.set(this.scale(particle));
  }

  /** Convert a frame's original pixel size to scene size, keeping all animation frames uniformly scaled. */
  scale(particle) {
    // Native attribute functions may be evaluated before onSpawn initializes
    // the material state. onSpawn immediately installs the real sprite size.
    if (!particle.beamState) return 1;
    const reference = particle.texture?.orig?.width ?? particle.texture?.width ?? 1;
    const size = finite(this.config.spriteSize, 1, 256, 32);
    const pulse = 1 + Math.sin(this.elapsed * 2 + particle.beamState.phase) * finite(this.config.pulseAmount, 0, 0.25, 0);
    return size / reference * particle.beamState.baseScale * pulse;
  }

  /** Install the first native pose after onSpawn, before the next animation tick. */
  initialize(particle, offsetX, offsetY) {
    this.update(particle, offsetX, offsetY);
  }

  /** Adapt the visible path occupancy without reallocating either engine's bounded pool. */
  activeCount() {
    const spacing = finite(this.config.spacing, 1, 1000, 24) * this.widthScale;
    return Math.min(this.config.count, Math.max(1, Math.ceil(this.path.totalLength / spacing)));
  }

  /** Animate the named sequence, then place this role in world space or generator-local space. */
  update(particle, offsetX = 0, offsetY = 0) {
    this.animate(particle);
    const state = particle.beamState, role = this.config.placement;
    const baseScale = this.scale(particle);
    particle.scale.set(baseScale);
    let position, rotation = 0, fit = 1;
    if (role === "path") {
      const count = this.activeCount();
      if (state.slot >= count || !this.path.totalLength) { this.#hide(particle, offsetX, offsetY); return; }
      // Overlapping ribbon tiles preserve coverage; the finer filaments use
      // the base motion's new random starting point and speed at each birth.
      const distance = this.config.continuous ? state.slot / count * this.path.totalLength
        + this.elapsed * finite(this.config.speed, -2000, 2000, 0) : this.distance(state);
      const point = sampleBeamPath(this.path, distance);
      if (!point) { this.#hide(particle, offsetX, offsetY); return; }
      const segment = this.path.segments[point.segmentIndex];
      const planes = segmentPlanes(this.path, segment);
      let wave = Math.sin(this.elapsed * 2.5 + state.phase) * finite(this.config.waveAmplitude, 0, 10, 0) * this.widthScale;
      // Clamp the center's lateral motion before fitting its quad to contact
      // planes, including grazing wall angles where a wide sprite could leak.
      for (const plane of planes) {
        const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
        const projection = point.normal.x * plane.normal.x + point.normal.y * plane.normal.y;
        if (projection > 1e-8) wave = Math.max(wave, -clearance / projection);
        if (projection < -1e-8) wave = Math.min(wave, clearance / -projection);
      }
      position = { x: point.x + point.normal.x * wave, y: point.y + point.normal.y * wave };
      rotation = point.rotation;
      for (const plane of planes) {
        const support = -minimumProjection(particle, rotation, baseScale, plane.normal);
        if (support > 0) fit = Math.min(fit, Math.max(0, dotDifference(position, plane.point, plane.normal)) / support);
      }
      particle.alpha *= Math.min(1, fit * 4);
    } else {
      const contacts = this.#contacts(role);
      const contact = role === "impact-sparks" ? contacts[0] : contacts[state.slot];
      if (!contact) { this.#hide(particle, offsetX, offsetY); return; }
      position = { ...contact.point };
      rotation = role === "source" ? 0 : Math.atan2(contact.normal.y, contact.normal.x);
      if (role === "impact-sparks") {
        const lifetime = this.config.lifetime / 1000;
        const age = ((this.elapsed / lifetime + state.phase / (Math.PI * 2)) % 1 + 1) % 1;
        const spread = finite(this.config.spreadDegrees, 0, 175, 110) * Math.PI / 180;
        rotation += Math.sin(state.phase * 2.17) * spread / 2;
        const shift = Math.max(0, -minimumProjection(particle, rotation, baseScale, contact.normal));
        position.x += contact.normal.x * shift + Math.cos(rotation) * age * lifetime * finite(this.config.speed, 0, 300, 85);
        position.y += contact.normal.y * shift + Math.sin(rotation) * age * lifetime * finite(this.config.speed, 0, 300, 85);
        particle.alpha *= Math.sin(age * Math.PI);
      }
    }
    particle.x = position.x - offsetX;
    particle.y = position.y - offsetY;
    particle.rotation = rotation;
    particle.scale.set(baseScale * Math.min(1, fit));
    particle.alpha *= 1 - finite(this.config.shimmer, 0, 0.5, 0) * (0.5 + 0.5 * Math.sin(this.elapsed * 9 + state.phase));
  }

  /** Keep unused pool slots degenerate and inside the beam's bounds until needed again. */
  #hide(particle, offsetX, offsetY) {
    const origin = this.path.points?.[0] ?? { x: 0, y: 0 };
    particle.x = origin.x - offsetX;
    particle.y = origin.y - offsetY;
    particle.rotation = 0;
    particle.alpha = 0;
    particle.scale.set(0);
  }


  /** Cache actual source/reflection/terminal records until the canonical path object changes. */
  #contacts(role) {
    if (this.contactPath !== this.path) {
      this.contactPath = this.path;
      this.contacts = this.path.segments.flatMap((segment, index, segments) => {
        const result = [];
        if (!index) result.push({ role: "source", point: segment.start, normal: { x: segment.dx / segment.length, y: segment.dy / segment.length } });
        const hit = segment.collision;
        if (hit?.wallId && hit.edgeType !== "outerBounds") {
          const kind = hit.reflected ? "reflection" : index === segments.length - 1 ? "impact" : null;
          if (kind) result.push({ role: kind, point: segment.end,
            normal: hit.surfaceNormal ?? { x: -segment.dx / segment.length, y: -segment.dy / segment.length } });
        }
        return result;
      });
    }
    return this.contacts.filter(contact => contact.role === (role === "impact-sparks" ? "impact" : role));
  }
}

/** Keep material numbers finite before they reach transforms or animation arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
