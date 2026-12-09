/** A fine radiant light stroke with small twinkling glints, drifting motes and a source halo. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { RadiantParticleMotion } from "./RadiantParticleMotion.js";
const texture = "modules/foundry-beams/assets/particles/radiant/radiant-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/radiant/radiant-atlas.json";
const roles = new Set(["radiant-light", "radiant-spark", "radiant-mote", "radiant-source"]);

export class RadiantParticleStyle extends ParticleBeamStyle {
  static id = "radiant-particle";
  static label = "Radiant Particle";
  static editorLabel = "foundry-beams.RadiantParticle.Details";
  static editorToggles = [
    { path: "light.enabled", label: "foundry-beams.RadiantParticle.Light" },
    { path: "sparkles.enabled", label: "foundry-beams.RadiantParticle.Sparkles" },
    { path: "motes.enabled", label: "foundry-beams.RadiantParticle.Motes" },
    { path: "source.enabled", label: "foundry-beams.RadiantParticle.Source" }
  ];
  static editorNumbers = [
    { path: "radiance.speed", label: "foundry-beams.RadiantParticle.Speed", hint: "foundry-beams.RadiantParticle.SpeedHint", min: -400, max: 400, step: 5 },
    { path: "radiance.sparkleSpacing", label: "foundry-beams.RadiantParticle.Spacing", hint: "foundry-beams.RadiantParticle.SpacingHint", min: 20, max: 200, step: 5 }
  ];

  /** Keep the light linear and narrow; the small independent detail layers supply movement and sparkle. */
  static createDefaultConfig() {
    return {
      radiance: { speed: 100, sparkleSpacing: 60 },
      light: { enabled: true }, sparkles: { enabled: true }, motes: { enabled: true }, source: { enabled: true },
      beamLayers: [
        { name: "radiant-light", placement: "radiant-light", control: "light", colorRole: "beam",
          count: 192, spacing: 18, spriteSize: 56, speedFactor: 0.5, driftRadius: 0, scale: 1,
          color: 0xffedbc, alpha: 0.65, lifetime: 6000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "light", playback: { mode: "ping-pong", fps: 6 } } },
        { name: "small-glints", placement: "radiant-spark", control: "sparkles", colorRole: "detail",
          count: 48, spacing: 60, spriteSize: 32, speedFactor: 0.8, driftRadius: 2.4, scale: 1, scaleJitter: 0.2,
          color: 0xfff9db, alpha: 0.95, lifetime: 4000, fade: { in: 0.04, out: 0.1 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "sparkle", playback: { mode: "ping-pong", fps: 10 } } },
        { name: "light-motes", placement: "radiant-mote", control: "motes", colorRole: "detail",
          count: 40, spacing: 90, spriteSize: 16, speedFactor: 0.35, driftRadius: 4, scale: 1, scaleJitter: 0.25,
          color: 0xffe4b3, alpha: 0.5, lifetime: 5000, fade: { in: 0.1, out: 0.15 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "mote", playback: { mode: "ping-pong", fps: 4 } } },
        { name: "source-halo", placement: "radiant-source", control: "source", colorRole: "detail",
          count: 1, spriteSize: 30, scale: 1, color: 0xffeed0, alpha: 0.65, lifetime: 6000, fade: { in: 0, out: 0 },
          texture, blendMode: "ADD", spriteSheet: { atlas, animation: "source", playback: { mode: "ping-pong", fps: 6 } } }
      ],
      baseLine: { enabled: false, width: 8 }
    };
  }

  /** Resolve declared switches and flow settings once before either backend creates its pools. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context), values = config.radiance ?? {};
    config.radiance = { speed: finite(values.speed, -400, 400, 100), sparkleSpacing: finite(values.sparkleSpacing, 20, 200, 60) };
    config.beamLayers = config.beamLayers.map(layer => roles.has(layer.placement) ? { ...layer,
      count: config[layer.control]?.enabled === false ? 0 : Math.min(layer.placement === "radiant-source" ? 1 : 192, layer.count),
      speed: config.radiance.speed * finite(layer.speedFactor, -2, 2, 0),
      spacing: layer.placement === "radiant-spark" ? config.radiance.sparkleSpacing : layer.spacing
    } : layer);
    return config;
  }

  /** Keep declared Radiant behavior material-local and custom layers on the ordinary inherited contract. */
  static createMotion(context) {
    return roles.has(context.config.placement) ? new RadiantParticleMotion(context) : super.createMotion(context);
  }
}

/** Preserve zero/reverse travel while keeping configurable values finite. */
function finite(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
