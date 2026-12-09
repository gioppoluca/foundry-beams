/**
 * Distance-based movement on the already reflected path. Both engines call the
 * same spawn/advance/scale/update methods; this class never tests wall collisions.
 * A style can subclass it and return the subclass from createMotion().
 */
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { compileSpriteAnimation, sampleSpriteFrame, applySpriteFrame } from "./ParticleSpriteAnimation.js";

export class BeamParticleMotion {
  /**
   * Keep the canonical path, resolved layer attributes and textures supplied by the chosen backend.
   */
  constructor({ path, config, textures, widthScale }) {
    Object.assign(this, { path, config, textures, widthScale });
    this.elapsed = 0;
    this.spriteAnimation = config.spriteAnimation ?? compileSpriteAnimation(config.spriteSheet?.playback,
      [{ name: "frames", frames: textures.map((_texture, index) => index) }]);
    this.spriteSample = {};
  }

  /** Both adapters supply milliseconds, regardless of their ticker API. */
  advance(milliseconds) {
    this.elapsed += Math.max(0, Math.min(Number(milliseconds) || 0, 100)) / 1000;
  }

  /**
   * Seed distance, speed, phase and scale for one particle. Both backends call the same motion contract.
   */
  spawn(particle) {
    const cfg = this.config;
    particle.beamState = {
      distance: Math.random() * this.path.totalLength,
      spawnTime: this.elapsed,
      baseScale: Number(cfg.scale ?? (0.45 + Math.random() * 0.85))
        * (1 + (Math.random() * 2 - 1) * Number(cfg.scaleJitter ?? 0)) * this.widthScale,
      speed: Number(cfg.speed ?? 200) * (0.75 + Math.random() * 0.5),
      phase: Math.random() * Math.PI * 2,
      frameOffset: Math.floor(Math.random() * this.textures.length)
    };
  }

  /**
   * Advance from the particle's seeded distance using elapsed seconds and its individual speed.
   */
  distance(state) {
    return state.distance + state.speed * (this.elapsed - state.spawnTime);
  }

  /** Sample preset-owned playback using this birth's choice; materials override only their clock or progress inputs. */
  animate(particle, options) {
    const state = particle.beamState;
    // Selection is synchronous. Reuse the small input record while resetting
    // every field, so adjacent particles cannot inherit a previous side/phase.
    const input = this.spriteSample;
    input.time = options?.time ?? this.elapsed;
    input.offset = options?.offset ?? state.frameOffset;
    input.choice = options?.choice ?? (state.frameOffset + 0.5) / this.textures.length;
    input.side = options?.side;
    input.progress = options?.progress ?? 0;
    input.holdProgress = options?.holdProgress ?? null;
    const frame = sampleSpriteFrame(this.spriteAnimation, input);
    applySpriteFrame(particle, this.textures, frame);
    return frame;
  }

  /**
   * Combine spawn scale with optional pulse and path-progress growth, without changing geometry.
   */
  scale(particle, now = performance.now()) {
    const state = particle.beamState;
    if (!state) return 1;
    let scale = state.baseScale;
    if (this.config.pulse) scale *= 1 + Math.sin(now * 0.012 + state.phase) * 0.28;
    if (this.config.growOverPath) {
      const length = this.path.totalLength;
      const progress = ((this.distance(state) % length) + length) % length / length;
      scale *= 0.5 + progress * 1.8;
    }
    return scale;
  }

  /** The engine supplies fresh base alpha each frame, before this modulation. */
  update(particle, offsetX = 0, offsetY = 0, now = performance.now()) {
    const cfg = this.config, state = particle.beamState;
    const distance = this.distance(state);
    const point = sampleBeamPath(this.path, distance);
    if (!point) return;
    const wave = Math.sin(distance * (cfg.waveFrequency ?? 0.03) + now * 0.006 + state.phase)
      * (cfg.waveAmplitude ?? 0) * this.widthScale;
    const jitter = (Math.random() - 0.5) * Number(cfg.jitter ?? 0) * this.widthScale;
    particle.x = point.x + point.normal.x * (wave + jitter) - offsetX;
    particle.y = point.y + point.normal.y * (wave + jitter) - offsetY;
    particle.rotation = point.rotation;
    if (cfg.growOverPath) particle.alpha *= Math.max(0.15, 1 - point.progress * 0.75);
    particle.alpha *= 1 - Math.random() * Number(cfg.flicker ?? 0);
    // A one-frame atlas still has an authored pivot. Plain image layers keep
    // their existing centered placement without frame-selection work.
    if (cfg.spriteSheet || this.textures.length > 1) {
      this.animate(particle, { time: now / 1000 });
    }
  }
}
