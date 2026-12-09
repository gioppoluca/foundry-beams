/** Animated sprite laser. Artwork, pool budgets and material parameters stay in this preset. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { LaserParticleMotion } from "./LaserParticleMotion.js";

const texture = "modules/foundry-beams/assets/particles/laser/laser-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/laser/laser-atlas.json";

export class LaserParticleStyle extends ParticleBeamStyle {
  static id = "laser-particle";
  static label = "Laser Particle";
  static editorLabel = "foundry-beams.LaserParticle.Details";
  static editorToggles = [
    { path: "source.enabled", label: "foundry-beams.LaserParticle.Source" },
    { path: "reflection.enabled", label: "foundry-beams.LaserParticle.Reflection" },
    { path: "impact.enabled", label: "foundry-beams.LaserParticle.Impact" },
    { path: "impact.sparksEnabled", label: "foundry-beams.LaserParticle.Sparks" }
  ];

  /**
   * Return overlapping filaments and contact sprites from one shared atlas.
   * Count is a pool capacity; spacing controls how many path sprites are visible.
   */
  static createDefaultConfig() {
    return {
      beamLayers: [
        { name: "ribbon", placement: "path", continuous: true, colorRole: "beam", count: 160, spacing: 24, spriteSize: 52,
          speed: 190, color: 0xff0000, whiteMix: 0, alpha: 0.38, scale: 1, scaleJitter: 0.04,
          waveAmplitude: 0.5, pulseAmount: 0.03, shimmer: 0.04, lifetime: 4000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "flow", playback: { mode: "ping-pong", fps: 12 } } },
        { name: "filaments", placement: "path", colorRole: "beam", count: 64, spacing: 54, spriteSize: 36,
          speed: 480, color: 0xff2222, whiteMix: 0.65, alpha: 0.72, scale: 1, scaleJitter: 0.08,
          waveAmplitude: 0.9, pulseAmount: 0.04, shimmer: 0.08, lifetime: 3000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "flow", playback: { mode: "ping-pong", fps: 18 } } },
        { name: "source", placement: "source", colorRole: "detail", count: 1, spriteSize: 28, color: 0xff2222,
          whiteMix: 0.4, alpha: 0.8, scale: 1, pulseAmount: 0.05, lifetime: 12000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "corona", playback: { mode: "ping-pong", fps: 12 } } },
        { name: "reflections", placement: "reflection", colorRole: "detail", count: 16, spriteSize: 24, color: 0xff2222,
          whiteMix: 0.45, alpha: 0.65, scale: 1, pulseAmount: 0.04, lifetime: 12000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "contact", playback: { mode: "ping-pong", fps: 12 } } },
        { name: "impact", placement: "impact", colorRole: "detail", count: 1, spriteSize: 38, color: 0xff2222,
          whiteMix: 0.5, alpha: 0.9, scale: 1, pulseAmount: 0.07, lifetime: 12000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "contact", playback: { mode: "ping-pong", fps: 16 } } },
        { name: "impact-sparks", placement: "impact-sparks", colorRole: "detail", count: 12, spriteSize: 13, color: 0xff2222,
          speed: 85, spreadDegrees: 110, whiteMix: 0.8, alpha: 0.8, scale: 1, scaleJitter: 0.1,
          pulseAmount: 0, lifetime: 650, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "flow", playback: { mode: "ping-pong", fps: 20 } } }
      ],
      source: { enabled: true }, reflection: { enabled: true }, impact: { enabled: true, sparksEnabled: true },
      // Retain the common width reference and explicit baseline override, but
      // let the default look come entirely from sprites, not geometric lines.
      baseLine: { enabled: false, color: 0xff0000, alpha: 0.2, width: 8, coreColor: 0xffffff, coreAlpha: 0.7, coreWidth: 1 }
    };
  }

  /** Bound this material's pools and whitening after common color/width normalization. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    config.beamLayers = config.beamLayers.map(layer => {
      if (!layer.placement) return layer;
      let count = Math.min(layer.placement === "path" ? 256 : 32, layer.count);
      if (layer.placement === "reflection") count = config.reflection?.enabled === false ? 0 : Math.min(count, context.beam.maxBounces ?? 0);
      if (layer.placement === "source" && config.source?.enabled === false) count = 0;
      if (layer.placement.startsWith("impact") && config.impact?.enabled === false) count = 0;
      if (layer.placement === "impact-sparks" && config.impact?.sparksEnabled === false) count = 0;
      const whiteMix = Math.min(1, Math.max(0, Number(layer.whiteMix) || 0));
      return { ...layer, count: Math.floor(count), color: whiten(layer.color, whiteMix) };
    });
    return config;
  }

  /** Keep custom layers on the common motion contract; opt sprite roles into laser-specific sampling. */
  static createMotion(context) {
    return context.config.placement ? new LaserParticleMotion(context) : super.createMotion(context);
  }
}

/** Preserve the selected hue while allowing the narrow filaments to approach white. */
function whiten(color, amount) {
  if (!amount || typeof color !== "number") return color;
  /** Blend one packed RGB channel toward white without changing the other channels. */
  const channel = shift => Math.round(((color >> shift) & 255) * (1 - amount) + 255 * amount);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
