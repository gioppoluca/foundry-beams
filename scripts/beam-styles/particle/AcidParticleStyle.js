/** A liquid acid stream with caustic vapor and paired spray/ground-reaction particles. */
import { ParticleBeamStyle } from "../../rendering/particle/ParticleBeamStyle.js";
import { AcidParticleMotion } from "./AcidParticleMotion.js";

const texture = "modules/foundry-beams/assets/particles/acid/acid-atlas.png";
const atlas = "modules/foundry-beams/assets/particles/acid/acid-atlas.json";

export class AcidParticleStyle extends ParticleBeamStyle {
  static id = "acid";
  static label = "Acid Particle";
  static editorLabel = "foundry-beams.AcidParticle.Details";
  static editorToggles = [
    { path: "stream.enabled", label: "foundry-beams.AcidParticle.Stream" },
    { path: "vapor.enabled", label: "foundry-beams.AcidParticle.Vapor" },
    { path: "spray.enabled", label: "foundry-beams.AcidParticle.Spray" },
    { path: "groundPuffs.enabled", label: "foundry-beams.AcidParticle.GroundPuffs" }
  ];

  /**
   * Return fresh artwork, bounded pools and the shared spray timing parameters.
   * Distances use the 8px width reference. Falling is a projected 2D visual arc,
   * not a second world-physics or floor-collision system.
   */
  static createDefaultConfig() {
    return {
      beamLayers: [
        { name: "liquid-stream", placement: "acid-stream", colorRole: "beam", count: 192,
          spacing: 20, spriteSize: 44, thickness: 3.2, speed: 220, scale: 1, scaleJitter: 0,
          color: 0x9cdd42, alpha: 0.9, lifetime: 8000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "stream", playback: { mode: "ping-pong", fps: 9 } } },
        { name: "caustic-vapor", placement: "acid-vapor", colorRole: "detail", count: 64,
          spacing: 44, spriteSize: 28, speed: 70, driftRadius: 2.2, tilt: 0.15,
          scale: 1, scaleJitter: 0.12, pulseAmount: 0.08, color: 0xc4d59c, alpha: 0.48,
          lifetime: 4800, fade: { in: 0.08, out: 0.18 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "vapor", playback: { mode: "ping-pong", fps: 6 } } },
        { name: "spray-droplets", placement: "acid-drop", colorRole: "detail", count: 48,
          spriteSize: 14, scale: 1, scaleJitter: 0.1, color: 0xb8ee58, alpha: 0.95,
          lifetime: 60000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "droplet", playback: { mode: "progress" } } },
        { name: "ground-reactions", placement: "acid-ground", colorRole: "detail", count: 48,
          spriteSize: 22, scale: 1, scaleJitter: 0, color: 0xcbd6ac, alpha: 0.72,
          lifetime: 60000, fade: { in: 0, out: 0 }, texture, blendMode: "NORMAL",
          spriteSheet: { atlas, animation: "reaction", playback: { mode: "progress" } } }
      ],
      stream: { enabled: true }, vapor: { enabled: true }, groundPuffs: { enabled: true },
      spray: { enabled: true, spacing: 72, flightSeconds: 0.68, puffSeconds: 0.62, pauseSeconds: 0.35,
        fallDistance: 16, arcHeight: 8, sideDistance: 12, forwardDistance: 10 },
      // All visible components come from sprites, including the liquid axis.
      baseLine: { enabled: false, width: 8 }
    };
  }

  /** Resolve dependent switches and one bounded, deterministic schedule shared by drops and their puffs. */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    const drop = config.beamLayers.find(layer => layer.placement === "acid-drop");
    const slots = config.spray?.enabled === false ? 0 : Math.min(64, drop?.count ?? 0);
    const spray = { ...config.spray, slots, seed: hashId(context.beam.id) };
    config.beamLayers = config.beamLayers.map(layer => {
      if (layer.placement === "acid-stream") return { ...layer, count: config.stream?.enabled === false ? 0 : Math.min(256, layer.count) };
      if (layer.placement === "acid-vapor") return { ...layer, count: config.vapor?.enabled === false ? 0 : Math.min(128, layer.count) };
      if (layer.placement === "acid-drop") return { ...layer, count: slots, spray };
      if (layer.placement === "acid-ground") return { ...layer, count: config.groundPuffs?.enabled === false ? 0 : Math.min(slots, layer.count), spray };
      return layer;
    });
    return config;
  }

  /** Use acid motion for its four roles while leaving explicit custom layers on the common extension point. */
  static createMotion(context) {
    return ["acid-stream", "acid-vapor", "acid-drop", "acid-ground"].includes(context.config.placement)
      ? new AcidParticleMotion(context) : super.createMotion(context);
  }
}

/** Give each beam stable client-independent spray variation without storing runtime seeds on the Scene. */
function hashId(value) {
  let hash = 2166136261;
  for (const character of String(value ?? "acid")) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}
