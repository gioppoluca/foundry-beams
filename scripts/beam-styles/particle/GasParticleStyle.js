/** A confined vapor stream with a faint axial guide and animated rolling smoke. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { GasParticleMotion } from "./GasParticleMotion.js";

const texture = "modules/foundry-beams/assets/particles/gas/gas-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/gas/gas-atlas.json";

export class GasParticleStyle extends ParticleBeamStyle {
  static id = "gas";
  static label = "Gas Particle";
  static editorLabel = "foundry-beams.GasParticle.Details";
  static editorToggles = [
    { path: "guide.enabled", label: "foundry-beams.GasParticle.Guide" },
    { path: "wisps.enabled", label: "foundry-beams.GasParticle.Wisps" },
    { path: "puffs.enabled", label: "foundry-beams.GasParticle.Puffs" }
  ];

  /**
   * Return bounded pools. Spacing controls visible density; all sizes and drift
   * radii use the common 8px beam-width reference. Normal alpha blending keeps
   * the smoke readable as vapor rather than an additive energy effect.
   */
  static createDefaultConfig() {
    return {
      beamLayers: [
        { name: "mist-guide", placement: "gas-guide", colorRole: "beam", count: 192, spacing: 22, spriteSize: 44,
          thickness: 1.8, speed: 80, scale: 1, scaleJitter: 0, color: 0x88aa88, alpha: 0.62,
          lifetime: 6000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "guide", playback: { mode: "ping-pong", fps: 5 } } },
        { name: "rolling-vapor", placement: "gas-wisp", colorRole: "detail", count: 96, spacing: 30,
          spriteSize: 32, speed: 105, driftRadius: 1.8, rollSpeed: 0.9, tilt: 0.12,
          scale: 1, scaleJitter: 0.1, pulseAmount: 0.07, color: 0x99b899, alpha: 0.58,
          lifetime: 4800, fade: { in: 0.08, out: 0.18 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "rolling", playback: { mode: "ping-pong", fps: 6 } } },
        { name: "small-puffs", placement: "gas-puff", colorRole: "detail", count: 32, spacing: 85,
          spriteSize: 26, speed: 73, driftRadius: 3, rollSpeed: 0.7, tilt: 0.32,
          scale: 1, scaleJitter: 0.15, pulseAmount: 0.12, color: 0xa7bba7, alpha: 0.42,
          lifetime: 5400, fade: { in: 0.12, out: 0.22 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "puff", playback: { mode: "ping-pong", fps: 4 } } }
      ],
      guide: { enabled: true }, wisps: { enabled: true }, puffs: { enabled: true },
      // The guide is made of sprites too. Width is only the shared reference;
      // no geometric baseline or material shader is enabled by this preset.
      baseLine: { enabled: false, width: 8 }
    };
  }

  /** Apply the three editor switches without changing the shared path or backend contract. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    config.beamLayers = config.beamLayers.map(layer => {
      const control = { "gas-guide": "guide", "gas-wisp": "wisps", "gas-puff": "puffs" }[layer.placement];
      if (!control) return layer;
      const capacity = layer.placement === "gas-guide" ? 256 : 128;
      return { ...layer, count: config[control]?.enabled === false ? 0 : Math.min(capacity, layer.count) };
    });
    return config;
  }

  /** Keep custom layers extensible; only the declared Gas roles use confined vapor motion. */
  static createMotion(context) {
    return ["gas-guide", "gas-wisp", "gas-puff"].includes(context.config.placement)
      ? new GasParticleMotion(context) : super.createMotion(context);
  }
}
