/** Small material base for anchored ground eruptions; concrete presets own their artwork and layers. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { GroundParticleMotion } from "./GroundParticleMotion.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const roles = new Set(["ground-body", "ground-mark", "ground-haze", "ground-chips"]);

export class GroundParticleStyle extends ParticleBeamStyle {
  static groundLayout = "radial";
  static groundDistribution = { positionJitter: 0.8, sizeVariation: 0.28, angleSpread: 0 };
  static editorNumbers = [
    { path: "ground.spacing", label: "foundry-beams.GroundParticles.Spacing", hint: "foundry-beams.GroundParticles.SpacingHint", min: 24, max: 240, step: 4 },
    { path: "ground.speed", label: "foundry-beams.GroundParticles.Speed", hint: "foundry-beams.GroundParticles.SpeedHint", min: 0, max: 600, step: 5 },
    { path: "ground.cycle", label: "foundry-beams.GroundParticles.Cycle", hint: "foundry-beams.GroundParticles.CycleHint", min: 1, max: 8, step: 0.1 }
  ];

  /** Resolve shared station timing and role switches without changing logical geometry or engine ownership. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context), defaults = this.createDefaultConfig().ground;
    const ground = config.ground ?? {};
    config.ground = Object.fromEntries(this.editorNumbers.map(control => {
      const key = control.path.split(".")[1];
      return [key, finite(ground[key], control.min, control.max, defaults[key])];
    }));
    const lateral = this.groundLayout === "scattered-sides";
    config.beamLayers = config.beamLayers.map(layer => roles.has(layer.placement) ? { ...layer,
      // Every slot is independent, including odd hand capacities. All roles
      // share the same density, seed and capacity so details follow their body.
      count: config[layer.control]?.enabled === false ? 0 : Math.min(64, layer.count),
      layout: this.groundLayout, stationSpacing: config.ground.spacing,
      layoutSeed: `${this.id}:${context.beam.id ?? context.beam._id ?? ""}`,
      layoutCapacity: 64, layoutDensity: lateral ? 2 : 1,
      positionJitter: finite(this.groundDistribution.positionJitter, 0, 0.9, 0.8),
      sizeVariation: finite(this.groundDistribution.sizeVariation, 0, 0.45, 0.28),
      angleSpread: finite(this.groundDistribution.angleSpread, 0, 15, 0),
      propagationSpeed: config.ground.speed, cycleSeconds: config.ground.cycle,
      bodySize: config.ground.size, scatterRadius: config.ground.scatter ?? 0,
      clawReach: config.ground.reach, sideOffset: config.ground.sideOffset ?? 0,
      beamHalfWidth: Number(context.beam.beamWidth ?? DEFAULT_BEAM_WIDTH) / 2
    } : layer);
    return config;
  }

  /** Use anchored emergence for ground roles; custom layers retain the ordinary motion extension point. */
  static createMotion(context) {
    return roles.has(context.config.placement) ? new GroundParticleMotion(context) : super.createMotion(context);
  }
}

/** Keep valid zero propagation while bounding artist/API numbers before animation starts. */
function finite(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
