/** Compact braided current with travelling charge knots and small electrical sparks. */
import { ElectricParticleStyle } from "./ElectricParticleStyle.js";

const texture = "modules/foundry-beams/assets/particles/electricity/electricity-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/electricity/electricity-atlas.json";

export class ElectricityParticleStyle extends ElectricParticleStyle {
  static id = "electricity";
  static label = "Electricity Particle";
  static editorLabel = "foundry-beams.ElectricityParticle.Details";
  static editorToggles = [
    { path: "current.enabled", label: "foundry-beams.ElectricityParticle.Current" },
    { path: "charges.enabled", label: "foundry-beams.ElectricityParticle.Charges" },
    { path: "sparks.enabled", label: "foundry-beams.ElectricParticles.Sparks" },
    { path: "source.enabled", label: "foundry-beams.ElectricParticles.Source" }
  ];

  /** Own this material’s artwork, travel rhythm, layer sizes, tints and bounded allocation budgets. */
  static createDefaultConfig() {
    return {
      flow: { speed: 240, waveLength: 140, pulseStrength: 0.65 },
      current: { enabled: true }, charges: { enabled: true }, sparks: { enabled: true }, source: { enabled: true },
      beamLayers: [
        { name: "braided-current", placement: "electric-strand", control: "current", colorRole: "beam",
          count: 192, spacing: 35, spriteSize: 64, speedFactor: 0.35, driftRadius: 0.25, scale: 1, scaleJitter: 0,
          color: 0x45c8ff, alpha: 0.85, lifetime: 5000, fade: { in: 0, out: 0 }, pulseFloor: 0.55,
          pulseSharpness: 3, dilation: 0.04,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "current", playback: { mode: "ping-pong", fps: 12 } } },
        { name: "travelling-charges", placement: "electric-charge", control: "charges", colorRole: "detail",
          count: 32, spacing: 95, spriteSize: 31, speedFactor: 1.2, driftRadius: 0.8, scale: 1, scaleJitter: 0.06,
          color: 0xa4eaff, alpha: 0.82, lifetime: 3600, fade: { in: 0.04, out: 0.08 }, pulseFloor: 0.3,
          pulseSharpness: 3, dilation: 0.13,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "charge", playback: { mode: "ping-pong", fps: 10 } } },
        { name: "micro-sparks", placement: "electric-spark", control: "sparks", colorRole: "detail",
          count: 24, spacing: 90, spriteSize: 18, speedFactor: 0.65, driftRadius: 2.3, driftSpeed: 4, tilt: 0.25,
          scale: 1, scaleJitter: 0.12, color: 0xb4eaff, alpha: 0.74, lifetime: 1200, fade: { in: 0.03, out: 0.18 },
          pulseFloor: 0.12, pulseSharpness: 5,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "spark", playback: { mode: "ping-pong", fps: 16 } } },
        { name: "source-corona", placement: "electric-source", control: "source", colorRole: "detail",
          count: 1, spriteSize: 30, spinSpeed: 0.3, scale: 1, color: 0x94e2ff, alpha: 0.82, lifetime: 5000,
          fade: { in: 0, out: 0 }, pulseFloor: 0.45, dilation: 0.14,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "source", playback: { mode: "ping-pong", fps: 10 } } }
      ],
      // Width is the common material reference; the default effect is entirely sprite-based.
      baseLine: { enabled: false, width: 8 }
    };
  }
}
