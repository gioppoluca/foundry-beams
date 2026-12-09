import { BaseBeamStyle } from "../BaseBeamStyle.js";
import { ParticleBeamEffect } from "./ParticleBeamEffect.js";
import { BeamParticleMotion } from "./BeamParticleMotion.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

/**
 * Shared material rules for particle styles. Override the defaults for a new
 * preset, createMotion for different particle movement, or createEffect for an
 * effect that needs its own implementation. Neither backend selects the motion.
 */
export class ParticleBeamStyle extends BaseBeamStyle {
  static family = "particle";
  static supportsDetailColor = true;

  /**
   * Apply main/detail tints, scale appearance widths from the preset reference,
   * and normalize particle counts, lifetimes and alpha exactly once for either engine.
   */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    const referenceWidth = Number(this.createDefaultConfig().baseLine?.width ?? DEFAULT_BEAM_WIDTH);
    const beamWidth = Number(context.beam.beamWidth ?? DEFAULT_BEAM_WIDTH);
    // Geometry and appearance must use the same default. An omitted width must
    // never turn every sprite transform into NaN while the path remains valid.
    if (!Number.isFinite(beamWidth) || beamWidth <= 0 || !Number.isFinite(referenceWidth) || referenceWidth <= 0) {
      throw new Error("Beam width and material reference width must be positive finite numbers.");
    }
    const widthScale = beamWidth / referenceWidth;
    const color = config.colorHex;

    // A common tint is optional: without it the layer palette stays independent.
    if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) {
      const tint = Number.parseInt(color.slice(1), 16);
      if (config.baseLine) config.baseLine.color = tint;
      for (const layer of config.beamLayers ?? []) layer.color = tint;
    }
    // Layers are details unless the material marks them as the beam body.
    // An explicit detail tint leaves the beam/HUD channel independent; omitting
    // it preserves the existing common-tint and per-layer palette behavior.
    if (this.supportsDetailColor && typeof config.detailColorHex === "string" && /^#[0-9a-f]{6}$/i.test(config.detailColorHex)) {
      const tint = Number.parseInt(config.detailColorHex.slice(1), 16);
      for (const layer of config.beamLayers ?? []) if (layer.colorRole !== "beam") layer.color = tint;
    }
    if (config.baseLine) {
      config.baseLine.width = Number(config.baseLine.width ?? referenceWidth) * widthScale;
      if (config.baseLine.coreWidth) config.baseLine.coreWidth *= widthScale;
    }
    config.beamLayers = (config.beamLayers ?? []).map(resolveLayer);
    return { ...config, widthScale };
  }

  /** Called once for each active layer. A subclass can return its own motion. */
  static createMotion(context) {
    return new BeamParticleMotion(context);
  }

  /**
   * Construct the shared particle wrapper with this concrete style as its motion and material owner.
   */
  static createEffect(context) {
    return new ParticleBeamEffect({
      ...context,
      styleClass: this
    });
  }
}

// These values are resolved once per appearance, before either engine sees a
// layer. In particular alpha must not receive its random range a second time.
function resolveLayer(config) {
  const count = Number(config.count ?? 100);
  const lifetime = Number(config.lifetime ?? 1400);
  if (!Number.isFinite(count) || count < 0 || !Number.isFinite(lifetime) || lifetime <= 0) {
    throw new Error("Invalid particle count or lifetime.");
  }
  return {
    ...config,
    count: Math.min(5000, Math.floor(count)),
    lifetime: Math.max(250, lifetime),
    alpha: typeof config.alpha === "number" ? [config.alpha * 0.65, config.alpha] : config.alpha ?? 1,
    fade: config.fade ?? { in: 0.05, out: 0.12 }
  };
}
