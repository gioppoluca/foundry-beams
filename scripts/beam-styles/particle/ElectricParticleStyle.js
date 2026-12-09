/** Shared control and motion contract; concrete electrical styles own their layers and artwork. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { ElectricParticleMotion } from "./ElectricParticleMotion.js";

const placements = new Set(["electric-strand", "electric-arc", "electric-charge", "electric-spark", "electric-source", "electric-contact"]);

export class ElectricParticleStyle extends ParticleBeamStyle {
  static editorNumbers = [
    { path: "flow.speed", label: "foundry-beams.ElectricParticles.Speed", hint: "foundry-beams.ElectricParticles.SpeedHint", min: -800, max: 800, step: 5 },
    { path: "flow.waveLength", label: "foundry-beams.ElectricParticles.WaveLength", hint: "foundry-beams.ElectricParticles.WaveLengthHint", min: 25, max: 600, step: 5 },
    { path: "flow.pulseStrength", label: "foundry-beams.ElectricParticles.PulseStrength", hint: "foundry-beams.ElectricParticles.PulseStrengthHint", min: 0, max: 1, step: 0.05 }
  ];

  /** Resolve switches, bounded budgets and shared travel controls once, before either engine starts. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context), defaults = this.createDefaultConfig().flow;
    const flow = config.flow ?? {};
    config.flow = { speed: finite(flow.speed, -800, 800, defaults.speed),
      waveLength: finite(flow.waveLength, 25, 600, defaults.waveLength),
      pulseStrength: finite(flow.pulseStrength, 0, 1, defaults.pulseStrength) };
    config.beamLayers = config.beamLayers.map(layer => {
      if (!placements.has(layer.placement)) return layer;
      const source = layer.placement === "electric-source", contact = layer.placement === "electric-contact";
      const capacity = source ? 1 : contact ? Math.floor(finite(context.beam.maxBounces, 0, 31, 0)) + 1
        : layer.placement === "electric-strand" ? 256 : 128;
      return { ...layer, count: config[layer.control]?.enabled === false ? 0 : Math.min(capacity, layer.count),
        speed: config.flow.speed * finite(layer.speedFactor, -2, 2, 1),
        pulseSpeed: config.flow.speed, waveLength: config.flow.waveLength, pulseStrength: config.flow.pulseStrength };
    });
    return config;
  }

  /** Custom layers keep the inherited motion factory; only declared electrical roles use this material motion. */
  static createMotion(context) {
    return placements.has(context.config.placement) ? new ElectricParticleMotion(context) : super.createMotion(context);
  }
}

/** Retain valid zero values while keeping API overrides within the same useful bounds as editor inputs. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}
