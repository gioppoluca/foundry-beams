/** Airy electrical ribbon made of woven filaments, folded arc curls and edge discharges. */
import { ElectricParticleStyle } from "./ElectricParticleStyle.js";

const texture = "modules/foundry-beams/assets/particles/electrical-sheet/electrical-sheet-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/electrical-sheet/electrical-sheet-atlas.json";

export class ElectricalSheetStyle extends ElectricParticleStyle {
  static id = "electrical-sheet";
  static label = "Electrical Filaments Particle";
  static editorLabel = "foundry-beams.ElectricalSheetParticle.Details";
  static editorToggles = [
    { path: "ribbon.enabled", label: "foundry-beams.ElectricalSheetParticle.Ribbon" },
    { path: "folds.enabled", label: "foundry-beams.ElectricalSheetParticle.Folds" },
    { path: "edges.enabled", label: "foundry-beams.ElectricalSheetParticle.Edges" },
    { path: "source.enabled", label: "foundry-beams.ElectricParticles.Source" }
  ];

  /** Own this material’s artwork, travel rhythm, layer sizes, tints and bounded allocation budgets. */
  static createDefaultConfig() {
    return {
      flow: { speed: 160, waveLength: 220, pulseStrength: 0.55 },
      ribbon: { enabled: true }, folds: { enabled: true }, edges: { enabled: true }, source: { enabled: true },
      beamLayers: [
        { name: "woven-ribbon", placement: "electric-strand", control: "ribbon", colorRole: "beam",
          count: 128, spacing: 40, spriteSize: 78, speedFactor: 0.35, driftRadius: 0.4, scale: 1, scaleJitter: 0,
          color: 0xa879ff, alpha: 0.64, lifetime: 6000, fade: { in: 0, out: 0 }, pulseFloor: 0.6,
          pulseSharpness: 2, dilation: 0.08,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "ribbon", playback: { mode: "ping-pong", fps: 7 } } },
        { name: "folded-arcs", placement: "electric-arc", control: "folds", colorRole: "detail",
          count: 48, spacing: 65, spriteSize: 50, speedFactor: 0.65, driftRadius: 1.7, driftSpeed: 1.4, tilt: 0.12,
          scale: 1, scaleJitter: 0.05, color: 0xc3a9ff, alpha: 0.48, lifetime: 4500, fade: { in: 0.05, out: 0.12 },
          pulseFloor: 0.25, pulseSharpness: 2, dilation: 0.16,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "fold", playback: { mode: "ping-pong", fps: 6 } } },
        { name: "edge-whiskers", placement: "electric-spark", control: "edges", colorRole: "detail",
          count: 48, spacing: 70, spriteSize: 33, speedFactor: 0.45, driftRadius: 4.5, driftSpeed: 1.8,
          reverseAlternate: true, scale: 1, scaleJitter: 0.05, color: 0xcfbaff, alpha: 0.52, lifetime: 4000,
          fade: { in: 0.05, out: 0.1 }, pulseFloor: 0.15, pulseSharpness: 3,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "edge", playback: { mode: "ping-pong", fps: 9 } } },
        { name: "source-loops", placement: "electric-source", control: "source", colorRole: "detail",
          count: 1, spriteSize: 38, spinSpeed: 0.18, scale: 1, color: 0xc4a2ff, alpha: 0.63, lifetime: 6000,
          fade: { in: 0, out: 0 }, pulseFloor: 0.55, dilation: 0.1,
          texture, blendMode: "ADD",
          spriteSheet: { atlas, animation: "source", playback: { mode: "ping-pong", fps: 7 } } }
      ],
      // Width is the common material reference; the default effect is entirely sprite-based.
      baseLine: { enabled: false, width: 8 }
    };
  }
}
