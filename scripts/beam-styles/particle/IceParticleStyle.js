/** Slender particle-only cold beam: a frost filament, drifting wisps and independently tumbling snow crystals. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { IceParticleMotion } from "./IceParticleMotion.js";

const texture = "modules/foundry-beams/assets/particles/ice/ice-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/ice/ice-atlas.json";

export class IceParticleStyle extends ParticleBeamStyle {
  static id = "ice";
  static label = "Ice Particle";
  static editorLabel = "foundry-beams.IceParticle.Details";
  static editorToggles = [
    { path: "filament.enabled", label: "foundry-beams.IceParticle.Filament" },
    { path: "wisps.enabled", label: "foundry-beams.IceParticle.Wisps" },
    { path: "crystals.enabled", label: "foundry-beams.IceParticle.Crystals" }
  ];

  /**
   * Return fresh, bounded layer definitions. Sizes/radii use the 8px width reference;
   * counts are pool capacities and spacing controls visible density along the whole path.
   */
  static createDefaultConfig() {
    return {
      beamLayers: [
        { name: "frost-filament", placement: "axis", colorRole: "beam", count: 256, spacing: 20, spriteSize: 48,
          speed: 140, color: 0xb9efff, whiteMix: 0.25, alpha: 0.58, scale: 1, scaleJitter: 0,
          pulseAmount: 0, lifetime: 6000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "filament", playback: { mode: "ping-pong", fps: 8 } } },
        { name: "ice-wisps", placement: "wisp", colorRole: "detail", count: 48, spacing: 54, spriteSize: 38,
          speed: 220, color: 0xa4dcff, whiteMix: 0.1, alpha: 0.58, scale: 1, scaleJitter: 0.12,
          orbitRadius: 3.4, orbitSpeed: 2.2, axialSway: 4, tilt: 0.16, pulseAmount: 0.06,
          lifetime: 4200, fade: { in: 0.06, out: 0.16 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "wisp", playback: { mode: "ping-pong", fps: 10 } } },
        { name: "snow-crystals", placement: "crystal", colorRole: "detail", count: 64, spacing: 72, spriteSize: 16,
          speed: 115, color: 0xe8fbff, whiteMix: 0.6, alpha: 0.92, scale: 1, scaleJitter: 0.28,
          orbitRadius: 6.5, orbitSpeed: 3.3, axialSway: 7, spinSpeed: 2.1, pulseAmount: 0.1,
          lifetime: 4600, fade: { in: 0.08, out: 0.18 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "crystals", playback: { mode: "variant" } } }
      ],
      filament: { enabled: true }, wisps: { enabled: true }, crystals: { enabled: true },
      // The visible axis is made of sprites too. This is only the common width
      // reference; no geometric baseline or shader is enabled by this material.
      baseLine: { enabled: false, color: 0xb9efff, alpha: 0.2, width: 8, coreColor: 0xffffff, coreAlpha: 0.55, coreWidth: 1 }
    };
  }

  /** Apply material toggles, bounded pools and pale crystal highlights after common tint/width normalization. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    config.beamLayers = config.beamLayers.map(layer => {
      const control = { axis: "filament", wisp: "wisps", crystal: "crystals" }[layer.placement];
      if (!control) return layer;
      const count = config[control]?.enabled === false ? 0 : Math.min(layer.placement === "axis" ? 256 : 128, layer.count);
      const amount = Math.min(1, Math.max(0, Number(layer.whiteMix) || 0));
      return { ...layer, count: Math.floor(count), color: whiten(layer.color, amount) };
    });
    return config;
  }

  /** Keep custom layers extensible through the base class; only the three Ice roles use vortex motion. */
  static createMotion(context) {
    return ["axis", "wisp", "crystal"].includes(context.config.placement)
      ? new IceParticleMotion(context) : super.createMotion(context);
  }
}

/** Retain the selected hue while letting fine snow-crystal facets approach white. */
function whiten(color, amount) {
  if (!amount || typeof color !== "number") return color;
  /** Blend one packed RGB channel toward white, leaving the other channels independent. */
  const channel = shift => Math.round(((color >> shift) & 255) * (1 - amount) + 255 * amount);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
