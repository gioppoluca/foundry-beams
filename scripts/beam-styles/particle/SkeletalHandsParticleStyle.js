/** Independent zenith-view hands claw outward from scattered wrist roots on both beam edges. */
import { GroundParticleStyle } from "./GroundParticleStyle.js";
const texture = "modules/foundry-beams/assets/particles/skeletal-hands/skeletal-hands-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/skeletal-hands/skeletal-hands-atlas.json";

export class SkeletalHandsParticleStyle extends GroundParticleStyle {
  static id = "skeletal-hands";
  static label = "Skeletal Hands Particle";
  static editorLabel = "foundry-beams.SkeletalHands.Details";
  static groundLayout = "scattered-sides";
  // A new size and rake is sampled at each hand's birth. The static rake and
  // animated grip sweep together stay within 15 degrees of the local normal.
  static groundDistribution = { positionJitter: 0.8, sizeVariation: 0.28, angleSpread: 15 };
  static editorNumbers = [
    ...GroundParticleStyle.editorNumbers.map(control => control.path === "ground.spacing" ? { ...control,
      label: "foundry-beams.SkeletalHands.Spacing", hint: "foundry-beams.SkeletalHands.SpacingHint" } : control),
    { path: "ground.reach", label: "foundry-beams.SkeletalHands.Reach", hint: "foundry-beams.SkeletalHands.ReachHint", min: 12, max: 72, step: 2 },
    { path: "ground.sideOffset", label: "foundry-beams.SkeletalHands.SideOffset", hint: "foundry-beams.SkeletalHands.SideOffsetHint", min: 0, max: 24, step: 1 }
  ];
  static editorToggles = [
    { path: "body.enabled", label: "foundry-beams.SkeletalHands.Body" },
    { path: "marks.enabled", label: "foundry-beams.GroundParticles.Marks" },
    { path: "haze.enabled", label: "foundry-beams.SkeletalHands.Mist" },
    { path: "chips.enabled", label: "foundry-beams.GroundParticles.Chips" }
  ];

  /** Preserve the per-side density while allocating individual reach-and-clutch roots and their details. */
  static createDefaultConfig() {
    return {
      ground: { spacing: 72, speed: 120, cycle: 4, reach: 28, sideOffset: 2 },
      body: { enabled: true }, marks: { enabled: true }, haze: { enabled: true }, chips: { enabled: true },
      beamLayers: [
        { name: "ground-fissures", placement: "ground-mark", control: "marks", colorRole: "detail",
          count: 64, spriteSize: 30, scale: 1, color: 0x716179, alpha: 0.65, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "mark", playback: { mode: "variant" } } },
        { name: "reaching-hands", placement: "ground-body", control: "body", colorRole: "beam",
          count: 64, spriteSize: 28, scale: 1, color: 0xf5e7cc, alpha: [1, 1],
          lifetime: 8000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL", spriteSheet: { atlas,
            sequences: [{ name: "negative-slender", side: 0 }, { name: "negative-gnarled", side: 0 },
              { name: "positive-slender", side: 1 }, { name: "positive-gnarled", side: 1 }],
            playback: { mode: "poses", hold: { pattern: [2 / 3, 1, 2 / 3, 1 / 3, 0, 1 / 3], repeats: 2 } } } },
        { name: "spectral-wisps", placement: "ground-haze", control: "haze", colorRole: "detail",
          count: 64, spriteSize: 30, scale: 1, color: 0xa390b9, alpha: 0.24, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "haze", playback: { mode: "progress" } } },
        { name: "loose-soil", placement: "ground-chips", control: "chips", colorRole: "detail",
          count: 64, spriteSize: 16, travel: 9, scale: 1, color: 0x9b8d91, alpha: 0.65, lifetime: 8000, fade: { in: 0, out: 0 },
          texture, blendMode: "NORMAL", spriteSheet: { atlas, animation: "chips", playback: { mode: "variant" } } }
      ],
      baseLine: { enabled: false, width: 8 }
    };
  }
}
