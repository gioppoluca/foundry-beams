/**
 * Foundry ParticleGenerator adapter. The style supplies resolved layer config
 * and a motion factory; Foundry owns pooling, lifetime, fade and its update loop.
 */
import { BeamCanvas } from "../../BeamCanvas.js";
import { blendMode } from "../textures.js";

export class NativeParticleBackend {
  static id = "particle-generator";

  /**
   * Keep the resolved context and a list of generators owned by this adapter.
   */
  constructor(context) {
    this.context = context;
    this.layers = [];
  }

  /**
   * Create a native generator for each non-empty layer. Foundry owns pooling and lifetime;
   * style motion supplies the reflected-path position and per-particle modulation.
   */
  create() {
    const Generator = foundry.canvas.animation?.ParticleGenerator;
    if (typeof Generator !== "function") throw new Error("ParticleGenerator is unavailable on this client.");
    const { id, path, layers, elevation, widthScale, createMotion } = this.context;
    for (const { config, textures } of layers) {
      const settings = config;
      if (!settings.count) continue;
      // Movement belongs to the style, not to this engine.
      const motion = createMotion({ path, config, textures, widthScale });
      const generator = new Generator({
        mode: "effect", container: canvas.primary, ticker: canvas.app.ticker,
        elevation, sort: 0, area: { path: path.points }, textures, count: settings.count,
        spawnRate: Math.ceil(settings.count * 1000 / (settings.lifetime * 0.65)),
        lifetime: [settings.lifetime * 0.75, settings.lifetime * 1.25],
        velocity: { x: 0, y: 0 }, constraintMode: "none",
        blend: blendMode(config.blendMode), particleAnchor: { x: 0.5, y: 0.5 },
        tint: config.color ?? 0xffffff, alpha: settings.alpha, fade: settings.fade,
        scale: { fn: particle => motion.scale(particle) },
        onTick: dt => motion.advance(dt),
        onSpawn: (particle, { generator: owner }) => {
          motion.spawn(particle);
          // Sprite roles can initialize their first pose immediately; source
          // and impact sprites must not flash at a random point on the path.
          motion.initialize?.(particle, owner.bounds.x, owner.bounds.y);
        },
        // Native callbacks use generator-local coordinates.
        onUpdate: (particle, { generator: owner }) => motion.update(particle, owner.bounds.x, owner.bounds.y)
      });
      this.layers.push({ generator, motion });
      generator.start({ spawn: settings.count });
      if (generator.particlesContainer) {
        BeamCanvas.configureParticleOrder(generator.particlesContainer);
        generator.particlesContainer.name =
          "foundry-beams." + id + ".native." + (config.name ?? "particles");
      }
    }
    canvas.primary.sortChildren();
  }

  /**
   * Point existing motion instances and generator spawn areas at a newly calculated visual path.
   */
  updatePath(path) {
    for (const { generator, motion } of this.layers) {
      motion.path = path;
      generator.spawnArea = { path: path.points };
    }
  }

  /**
   * Hard-stop every owned generator so its ticker and particles are released immediately.
   */
  destroy() {
    for (const { generator } of this.layers) {
      try { generator.stop({ hard: true }); }
      catch (error) { console.error("foundry-beams native cleanup", error); }
    }
    this.layers = [];
  }

  /**
   * Report generator and particle counts for the wrapper diagnostics.
   */
  status() {
    return {
      backend: NativeParticleBackend.id, layerCount: this.layers.length,
      particleCount: this.layers.reduce((n, layer) => n + layer.generator.particles.length, 0)
    };
  }
}
