/**
 * Engine-independent particle wrapper: assets, appearance and baseline.
 * Engine adapters own sprites, emission and their local update loop.
 */
import { BaseBeamEffect } from "../BaseBeamEffect.js";
import { BeamCanvas } from "../BeamCanvas.js";
import { resolveTexture, resolveParticleSpriteSheet } from "./textures.js";
import { createParticleBackend, resolveParticleBackend } from "./ParticleBackendFactory.js";

export class ParticleBeamEffect extends BaseBeamEffect {
  /**
   * Store wrapper state and a revision counter that invalidates asynchronous texture loads.
   */
  constructor(context) {
    super(context);
    this.backend = null;
    this.layers = [];
    this.revision = 0;
    this.appearanceKey = "";
  }

  /**
   * Start the requested particle engine once and draw the optional continuous baseline.
   */
  async create() {
    return this.refresh(this.context);
  }

  /** Reuse the engine for path-only changes; appearance changes replace it. */
  async refresh(context) {
    if (this.destroyed) return this;
    const revision = ++this.revision;
    this._setContext(context);
    const backendId = resolveParticleBackend(this.config);
    const key = JSON.stringify([backendId, this.config]);
    if (key !== this.appearanceKey || !this.backend) {
      const layers = [];
      for (const config of this.config.beamLayers ?? []) {
        if (config.spriteSheet) {
          const { textures, animation } = await resolveParticleSpriteSheet(config.texture, config.spriteSheet);
          // Prepared banks are runtime-only. The raw preset remains the
          // appearance key and nothing is written back to Scene definitions.
          layers.push({ config: { ...config, spriteAnimation: animation }, textures });
        } else layers.push({ config, textures: [await resolveTexture(config.texture, config.size ?? 8)] });
      }
      // Texture loading can outlive a scene change or a newer appearance request.
      if (this.destroyed || revision !== this.revision) return this;
      this.#stop();
      this.layers = layers;
      this.backendId = backendId;
      this.appearanceKey = key;
      this.#start();
    } else {
      this.updatePath(context);
    }
    return this;
  }

  /** Prepared-pose updates only touch local geometry. No Document writes here. */
  updatePath(context) {
    const elevationChanged = this.config.elevation !== context.config.elevation;
    this._setContext(context);
    if (this.destroyed) return;
    if (elevationChanged) {
      this.#stop();
      this.#start();
      return;
    }
    this.backend?.updatePath(this.path);
    this.#drawBaseLine();
  }

  /**
   * Resolve textures before creating the engine; discard results if a newer appearance or teardown superseded them.
   */
  #start() {
    if (this.destroyed || !this.path?.totalLength) return;
    try {
      this.#drawBaseLine();
      // A fresh per-backend scope lets related layers share material state.
      // It contains no engine objects and is released with this backend.
      const shared = {};
      this.backend = createParticleBackend(this.backendId, {
        id: this.id, path: this.path, layers: this.layers,
        elevation: this.config.elevation, widthScale: Number(this.config.widthScale ?? 1),
        createMotion: options => this.styleClass.createMotion({ ...options, shared })
      });
      this.backend.create();
    } catch (error) {
      this.#stop();
      throw error;
    }
  }

  /**
   * Redraw the baseline and core on the current reflected segments without changing their path.
   */
  #drawBaseLine() {
    const cfg = this.config.baseLine;
    if (!cfg?.enabled) return;
    if (!this.root || this.root.beamElevation !== this.config.elevation) {
      this.root?.parent?.removeChild(this.root);
      this.root?.destroy({ children: true });
      this.root = BeamCanvas.createRoot({ id: this.id + ".baseline", elevation: this.config.elevation });
      this.glow = new PIXI.Graphics();
      this.core = new PIXI.Graphics();
      this.root.addChild(this.glow, this.core);
    }
    for (const [graphics, width, color, alpha] of [
      [this.glow, cfg.width ?? 6, cfg.color ?? 0xffffff, cfg.alpha ?? 0.25],
      [this.core, cfg.coreWidth ?? 1, cfg.coreColor ?? 0xffffff, cfg.coreAlpha ?? 0.8]
    ]) {
      graphics.clear();
      graphics.lineStyle(width, color, alpha);
      graphics.moveTo(this.points[0].x, this.points[0].y);
      for (let i = 1; i < this.points.length; i++) graphics.lineTo(this.points[i].x, this.points[i].y);
    }
  }

  // Textures are shared with the loader/cache; only owned display objects stop.
  #stop() {
    this.backend?.destroy();
    this.backend = null;
    this.root?.parent?.removeChild(this.root);
    this.root?.destroy({ children: true, texture: false, baseTexture: false });
    this.root = this.glow = this.core = null;
  }

  /**
   * Invalidate pending loads, stop the engine and release wrapper-owned display objects idempotently.
   */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    ++this.revision;
    this.#stop();
    this.layers = [];
  }

  /**
   * Expose the active backend and layer counts without leaking generator or texture instances.
   */
  status() {
    return {
      ...super.status(), backend: this.backendId,
      ...this.backend?.status(),
      elevation: this.config.elevation, pointCount: this.points.length,
      pathLength: this.path.totalLength
    };
  }
}
