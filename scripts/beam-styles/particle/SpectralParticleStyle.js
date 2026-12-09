/** Recognizable souls and trailing veils winding around a narrow ectoplasmic thread. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { SpectralParticleMotion } from "./SpectralParticleMotion.js";

const texture = "modules/foundry-beams/assets/particles/spectral/spectral-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/spectral/spectral-atlas.json";
const roles = new Set(["spectral-thread", "spectral-soul", "spectral-veil"]);
const parameters = [
  { key: "speed", min: -400, max: 400, step: 5, default: 130, label: "Speed" },
  { key: "orbitRadius", min: 0, max: 80, step: 2, default: 16, label: "Radius" },
  { key: "orbitSpeed", min: 0, max: 8, step: 0.1, default: 2, label: "OrbitSpeed" },
  { key: "spacing", min: 24, max: 220, step: 4, default: 80, label: "Spacing" },
  { key: "soulSize", min: 12, max: 120, step: 2, default: 48, label: "Size" },
  { key: "variation", min: 0, max: 1, step: 0.05, default: 1, label: "Variation" }
];

export class SpectralParticleStyle extends ParticleBeamStyle {
  static id = "spectral-particle";
  static label = "Spectral Particle";
  static editorLabel = "foundry-beams.SpectralParticle.Details";
  static editorNumbers = parameters.map(parameter => ({ path: `spectral.${parameter.key}`,
    label: `foundry-beams.SpectralParticle.${parameter.label}`, hint: `foundry-beams.SpectralParticle.${parameter.label}Hint`,
    min: parameter.min, max: parameter.max, step: parameter.step }));
  static editorToggles = [
    { path: "thread.enabled", label: "foundry-beams.SpectralParticle.Thread" },
    { path: "souls.enabled", label: "foundry-beams.SpectralParticle.Souls" },
    { path: "veils.enabled", label: "foundry-beams.SpectralParticle.Veils" }
  ];

  /** Return independent presets; artwork scale and orbital radii use the common 8px width reference. */
  static createDefaultConfig() {
    return {
      spectral: Object.fromEntries(parameters.map(parameter => [parameter.key, parameter.default])),
      thread: { enabled: true }, souls: { enabled: true }, veils: { enabled: true },
      beamLayers: [
        { name: "ectoplasmic-thread", placement: "spectral-thread", control: "thread", colorRole: "beam",
          count: 160, spacing: 28, spriteSize: 80, scale: 1, color: 0x8fbdab, alpha: 0.28,
          lifetime: 6500, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "veil", playback: { mode: "ping-pong", fps: 6 } } },
        { name: "orbiting-veils", placement: "spectral-veil", control: "veils", colorRole: "detail",
          count: 48, spacing: 64, spriteSize: 64, scale: 1, color: 0xc7e4db, alpha: 0.32,
          lifetime: 5400, fade: { in: 0.10, out: 0.18 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "veil", playback: { mode: "ping-pong", fps: 7 } } },
        { name: "wandering-souls", placement: "spectral-soul", control: "souls", colorRole: "detail",
          count: 64, spacing: 80, spriteSize: 48, scale: 1, color: 0xd5eae4, alpha: 0.92,
          lifetime: 6200, fade: { in: 0.09, out: 0.16 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, sequences: [ { name: "wraith" }, { name: "soul" }, { name: "specter" } ],
            playback: { mode: "ping-pong", fps: 8 } } }
      ],
      // The guiding line is artwork too; no geometric baseline or shader is allocated.
      baseLine: { enabled: false, width: 8 }
    };
  }

  /** Bound material controls once and pass the same resolved appearance to either particle backend. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context), values = config.spectral ?? {};
    config.spectral = Object.fromEntries(parameters.map(parameter => [parameter.key,
      finite(values[parameter.key], parameter.min, parameter.max, parameter.default)]));
    const controls = config.spectral;
    config.beamLayers = config.beamLayers.map(layer => {
      if (!roles.has(layer.placement)) return layer;
      const soul = layer.placement === "spectral-soul", thread = layer.placement === "spectral-thread";
      return { ...layer,
        count: config[layer.control]?.enabled === false ? 0 : Math.min(thread ? 160 : soul ? 64 : 48, layer.count),
        speed: controls.speed * (thread ? 0.35 : soul ? 1 : 0.65),
        orbitRadius: thread ? 0 : controls.orbitRadius * (soul ? 1 : 0.85),
        orbitSpeed: controls.orbitSpeed, variation: controls.variation,
        spacing: soul ? controls.spacing : layer.spacing,
        spriteSize: soul ? controls.soulSize : layer.spriteSize
      };
    });
    return config;
  }

  /** Keep Spectral motion local to its declared roles and custom extension layers on the inherited contract. */
  static createMotion(context) {
    return roles.has(context.config.placement) ? new SpectralParticleMotion(context) : super.createMotion(context);
  }
}

/** Preserve explicit zero and reverse flow while rejecting nonfinite runtime transforms. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
