/** Irregular zenith-view outcrops keep their own shape while growing on the shared beam path. */
import { GroundParticleStyle } from "./GroundParticleStyle.js";
const texture = "modules/foundry-beams/assets/particles/rock-spikes/rock-spikes-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/rock-spikes/rock-spikes-atlas.json";

export class RockSpikesParticleStyle extends GroundParticleStyle {
  static id = "rock-spikes";
  static label = "Rock Spikes Particle";
  static editorLabel = "foundry-beams.RockSpikes.Details";
  // These material ranges affect presentation only. One visible cycle keeps
  // its sampled footprint and silhouette; the next birth renews the samples.
  static groundDistribution = { positionJitter: 0.82, sizeVariation: 0.32, angleSpread: 0 };
  static editorNumbers = [
    ...GroundParticleStyle.editorNumbers,
    { path: "ground.size", label: "foundry-beams.RockSpikes.Size", hint: "foundry-beams.RockSpikes.SizeHint", min: 16, max: 96, step: 2 },
    { path: "ground.scatter", label: "foundry-beams.RockSpikes.Scatter", hint: "foundry-beams.RockSpikes.ScatterHint", min: 0, max: 24, step: 1 }
  ];
  static editorToggles = [
    { path: "body.enabled", label: "foundry-beams.RockSpikes.Body" },
    { path: "marks.enabled", label: "foundry-beams.GroundParticles.Marks" },
    { path: "haze.enabled", label: "foundry-beams.RockSpikes.Dust" },
    { path: "chips.enabled", label: "foundry-beams.GroundParticles.Chips" }
  ];

  /** Own irregular top-down shapes, radial emergence and bounded ground-detail pools. */
  static createDefaultConfig() {
    return {
      ground: { spacing: 64, speed: 180, cycle: 3.2, size: 36, scatter: 4 },
      body: { enabled: true }, marks: { enabled: true }, haze: { enabled: true }, chips: { enabled: true },
      beamLayers: [
        { name: "ground-cracks", placement: "ground-mark", control: "marks", colorRole: "detail",
          count: 64, spriteSize: 56, scale: 1, color: 0x958b7d, alpha: 0.65, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "mark", playback: { mode: "variant" } } },
        { name: "rising-spires", placement: "ground-body", control: "body", colorRole: "beam",
          count: 64, spriteSize: 36, scale: 1, color: 0xffffff, alpha: [1, 1],
          lifetime: 8000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "shapes", playback: { mode: "variant" } } },
        { name: "ground-dust", placement: "ground-haze", control: "haze", colorRole: "detail",
          count: 64, spriteSize: 42, scale: 1, color: 0xb2a28c, alpha: 0.28, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "haze", playback: { mode: "progress" } } },
        { name: "stone-chips", placement: "ground-chips", control: "chips", colorRole: "detail",
          count: 64, spriteSize: 19, travel: 12, scale: 1, color: 0xb5aea3, alpha: 0.8, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "chips", playback: { mode: "variant" } } }
      ],
      baseLine: { enabled: false, width: 8 }
    };
  }
}
