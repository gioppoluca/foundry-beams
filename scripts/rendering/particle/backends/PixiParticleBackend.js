/**
 * Custom PIXI adapter. It owns a reusable sprite pool and one ticker per beam.
 * Layer config is already resolved; the style supplies the movement implementation.
 */
import { BeamCanvas } from "../../BeamCanvas.js";
import { blendMode } from "../textures.js";

export class PixiParticleBackend {
  static id = "pixi";

  /**
   * Initialize the custom particle pool, elapsed time and ticker ownership without creating sprites.
   */
  constructor(context) {
    this.context = context;
    this.layers = [];
    this.root = null;
    this.elapsed = 0;
    this.ticker = canvas.app.ticker;
    // PIXI callbacks pass a frame scalar; deltaMS is the elapsed millisecond value.
    this.tick = () => this.update(this.ticker.deltaMS);
  }

  /**
   * Allocate one reusable sprite pool per layer and register the adapter's single update ticker.
   */
  create() {
    const { id, path, layers, elevation, widthScale, createMotion } = this.context;
    this.root = BeamCanvas.createRoot({ id: id + ".pixi", elevation });
    for (const { config, textures } of layers) {
      const settings = config;
      if (!settings.count) continue;
      const container = new PIXI.Container();
      container.name = "foundry-beams." + id + ".pixi." + (config.name ?? "particles");
      this.root.addChild(container);
      const layer = {
        motion: createMotion({ path, config, textures, widthScale }),
        particles: [], settings, alpha: numericAttribute(settings.alpha),
        color: colorAttribute(config.color ?? 0xffffff)
      };
      this.layers.push(layer);
      for (let i = 0; i < settings.count; i++) {
        const particle = new PIXI.Sprite(textures[i % textures.length]);
        particle.anchor.set(0.5);
        particle.blendMode = blendMode(config.blendMode);
        layer.particles.push(particle);
        container.addChild(particle);
        this.#spawn(layer, particle);
      }
    }
    if (this.layers.length) this.ticker.add(this.tick);
  }

  /** Reset an existing sprite in place when its particle lifetime ends. */
  #spawn(layer, particle) {
    layer.motion.spawn(particle);
    particle.time = 0;
    particle.beamBirth = this.elapsed;
    particle.beamLifetime = layer.settings.lifetime * (0.75 + Math.random() * 0.5);
    layer.alpha.spawn(particle);
    this.#draw(layer, particle, 0, performance.now());
  }

  /**
   * Evaluate lifetime alpha and tint, then apply style motion and scale to one live sprite.
   */
  #draw(layer, particle, dt, now) {
    const age = this.elapsed - particle.beamBirth;
    particle.time = Math.min(1, age / particle.beamLifetime);
    particle.alpha = layer.alpha.value(particle, dt) * fadeAlpha(layer.settings.fade, age, particle.beamLifetime);
    particle.tint = layer.color(particle, dt);
    particle.scale.set(layer.motion.scale(particle, now));
    layer.motion.update(particle, 0, 0, now);
  }

  /**
   * Advance milliseconds, recycle expired particles in place and update every live layer.
   */
  update(milliseconds) {
    const dt = Math.max(0, Math.min(Number(milliseconds) || 0, 100));
    this.elapsed += dt;
    const now = performance.now();
    for (const layer of this.layers) {
      layer.motion.advance(dt);
      for (const particle of layer.particles) {
        if (this.elapsed - particle.beamBirth >= particle.beamLifetime) this.#spawn(layer, particle);
        else this.#draw(layer, particle, dt, now);
      }
    }
  }

  /**
   * Replace each layer motion's path while keeping its particle pool and elapsed lifetime.
   */
  updatePath(path) {
    for (const layer of this.layers) layer.motion.path = path;
  }

  /**
   * Remove the adapter ticker and destroy its sprite containers without disposing shared textures.
   */
  destroy() {
    this.ticker.remove(this.tick);
    this.root?.parent?.removeChild(this.root);
    this.root?.destroy({ children: true, texture: false, baseTexture: false });
    this.root = null;
    this.layers = [];
  }

  /**
   * Report live pool sizes and engine identity without returning mutable sprites.
   */
  status() {
    return {
      backend: PixiParticleBackend.id, layerCount: this.layers.length,
      particleCount: this.layers.reduce((n, layer) => n + layer.particles.length, 0)
    };
  }
}

/** Compile native-like alpha attributes for this pool; motion remains owned by the style. */
function numericAttribute(spec) {
  const options = spec && typeof spec === "object" && !Array.isArray(spec) ? spec : {};
  const range = Array.isArray(spec) ? spec : typeof spec === "number" ? [spec, spec]
    : [options.min ?? 1, options.max ?? options.min ?? 1];
  if (range.length !== 2 || !range.every(Number.isFinite)) throw new Error("Invalid particle alpha range.");
  const curve = prepareCurve(options.curve, Number);
  return {
    /**
     * Choose a fresh base alpha at birth for a numeric range specification.
     */
    spawn(particle) { particle.beamAlphaBase = range[0] + Math.random() * (range[1] - range[0]); },
    /**
     * Read the configured alpha function, curve or birth value for the particle's current age.
     */
    value(particle, dt) {
      if (typeof options.fn === "function") return options.fn(particle, dt);
      return particle.beamAlphaBase * (curve ? curveAt(curve, particle.time, lerp, options.step) : 1);
    }
  };
}

/**
 * Compile a tint specification into a per-frame reader shared by all particles in the layer.
 */
function colorAttribute(spec) {
  if (spec && typeof spec.fn === "function") return (particle, dt) => spec.fn(particle, dt);
  if (spec?.curve) {
    const curve = prepareCurve(spec.curve, toColor);
    return particle => curveAt(curve, particle.time, lerpColor);
  }
  const color = toColor(spec);
  return () => color;
}

/**
   * Validate strictly ordered curve points and convert their values. Curves must span lifetime progress 0 to 1.
 */
function prepareCurve(points, convert) {
  if (!points) return null;
  if (!Array.isArray(points) || !points.length) throw new Error("Empty particle attribute curve.");
  const curve = points.map(point => ({ time: Number(point.time), value: convert(point.value) }));
  for (let i = 0; i < curve.length; i++) {
    const point = curve[i];
    if (!Number.isFinite(point.time) || point.time < 0 || point.time > 1
      || !Number.isFinite(point.value) || (i > 0 && point.time <= curve[i - 1].time)) {
      throw new Error("Invalid particle attribute curve.");
    }
  }
  if (curve[0].time !== 0 || curve[curve.length - 1].time !== 1) {
    throw new Error("Particle attribute curves must span normalized lifetime 0 to 1.");
  }
  return curve;
}

/**
 * Sample normalized lifetime progress with the requested interpolation or discrete step behavior.
 */
function curveAt(curve, time, interpolate, step = false) {
  if (time <= curve[0].time) return curve[0].value;
  for (let i = 1; i < curve.length; i++) {
    if (time <= curve[i].time) {
      const a = curve[i - 1], b = curve[i];
      return step && time < b.time ? a.value : interpolate(a.value, b.value, (time - a.time) / (b.time - a.time));
    }
  }
  return curve[curve.length - 1].value;
}

/** Interpolate one numeric attribute between curve endpoints. */
const lerp = (a, b, t) => a + (b - a) * t;
/** Normalize PIXI-supported color inputs to packed RGB before curve sampling. */
const toColor = value => new PIXI.Color(value).toNumber();
/**
 * Interpolate red, green and blue channels independently and return a packed RGB color.
 */
function lerpColor(a, b, t) {
  return (Math.round(lerp(a >> 16 & 255, b >> 16 & 255, t)) << 16)
    | (Math.round(lerp(a >> 8 & 255, b >> 8 & 255, t)) << 8)
    | Math.round(lerp(a & 255, b & 255, t));
}

/**
 * Compute fade-in/out alpha using either lifetime fractions or millisecond durations.
 */
function fadeAlpha(fade, age, lifetime) {
  /** Values below one denote a lifetime fraction; other positive values denote milliseconds. */
  const duration = value => value > 0 && value < 1 ? value * lifetime : Math.max(0, Number(value) || 0);
  const fadeIn = duration(fade.in), fadeOut = duration(fade.out);
  return Math.max(0, Math.min(1, fadeIn ? age / fadeIn : 1,
    fadeOut ? (lifetime - age) / fadeOut : 1));
}
