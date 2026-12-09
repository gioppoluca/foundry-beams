/** Forked lightning sprites with sharp travelling surges and incident-side wall contacts. */
import { ElectricParticleStyle } from "./ElectricParticleStyle.js";

const texture = "modules/foundry-beams/assets/particles/lightning/lightning-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/lightning/lightning-atlas.json";

export class LightningParticleStyle extends ElectricParticleStyle {
  static id = "lightning-particle";
  static label = "Lightning Particle";
  static editorLabel = "foundry-beams.LightningParticle.Details";
  static editorToggles = [
    { path: "leader.enabled", label: "foundry-beams.LightningParticle.Leader" },
    { path: "forks.enabled", label: "foundry-beams.LightningParticle.Forks" },
    { path: "sparks.enabled", label: "foundry-beams.ElectricParticles.Sparks" },
    { path: "source.enabled", label: "foundry-beams.ElectricParticles.Source" },
    { path: "contacts.enabled", label: "foundry-beams.LightningParticle.Contacts" }
  ];

  /** Own this material’s artwork, travel rhythm, layer sizes, tints and bounded allocation budgets. */
  static createDefaultConfig() {
    return {
      flow: { speed: 520, waveLength: 180, pulseStrength: 0.9 },
      leader: { enabled: true }, forks: { enabled: true }, sparks: { enabled: true }, source: { enabled: true }, contacts: { enabled: true },
      beamLayers: [
        { name: "lightning-leader", placement: "electric-strand", control: "leader", colorRole: "beam",
          count: 192, spacing: 40, spriteSize: 70, speedFactor: 0.18, driftRadius: 0.25, scale: 1, scaleJitter: 0,
          color: 0x8dccff, alpha: 0.96, lifetime: 4800, fade: { in: 0, out: 0 }, pulseFloor: 0.4,
          pulseSharpness: 7, dilation: 0.06,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "leader", playback: { mode: "ping-pong", fps: 22 } } },
        { name: "forked-discharges", placement: "electric-arc", control: "forks", colorRole: "detail",
          count: 48, spacing: 75, spriteSize: 62, speedFactor: 0.35, driftRadius: 0.8, reverseAlternate: true,
          scale: 1, scaleJitter: 0.06, color: 0xafd5ff, alpha: 0.92, lifetime: 2400, fade: { in: 0, out: 0 },
          pulseFloor: 0, pulseSharpness: 7, dilation: 0.12,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "fork", playback: { mode: "ping-pong", fps: 18 } } },
        { name: "discharge-sparks", placement: "electric-spark", control: "sparks", colorRole: "detail",
          count: 24, spacing: 100, spriteSize: 22, speedFactor: 1, driftRadius: 3.5, driftSpeed: 5, tilt: 0.4,
          scale: 1, scaleJitter: 0.1, color: 0xc3deff, alpha: 0.86, lifetime: 900, fade: { in: 0.02, out: 0.2 },
          pulseFloor: 0, pulseSharpness: 8,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "spark", playback: { mode: "ping-pong", fps: 24 } } },
        { name: "source-discharge", placement: "electric-source", control: "source", colorRole: "detail",
          count: 1, spriteSize: 36, spinSpeed: 0.2, scale: 1, color: 0xc3deff, alpha: 0.9, lifetime: 5000,
          fade: { in: 0, out: 0 }, pulseFloor: 0.2, pulseSharpness: 7,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "spark", playback: { mode: "ping-pong", fps: 20 } } },
        { name: "wall-discharges", placement: "electric-contact", control: "contacts", colorRole: "detail",
          count: 17, spriteSize: 52, scale: 1, color: 0xb0d8ff, alpha: 0.94, lifetime: 5000,
          fade: { in: 0, out: 0 }, pulseFloor: 0.15, pulseSharpness: 7, dilation: 0.16,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "contact", playback: { mode: "ping-pong", fps: 18 } } }
      ],
      // Width is the common material reference; the default effect is entirely sprite-based.
      baseLine: { enabled: false, width: 8 }
    };
  }
}
