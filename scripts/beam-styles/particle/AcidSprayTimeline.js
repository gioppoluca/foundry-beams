/**
 * One bounded spray schedule per running acid effect. Drop and ground-puff
 * layers share these birth plans, so both use the same landing point and time.
 * This class owns no display objects, ticker, Documents or collision queries.
 */
import { sampleBeamPath } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, dotDifference } from "../../rendering/particle/BeamSpriteGeometry.js";

export class AcidSprayTimeline {
  /** Normalize one detached set of material parameters and allocate a bounded plan cache. */
  constructor({ config = {}, widthScale = 1 } = {}) {
    this.widthScale = widthScale;
    this.slots = Math.floor(finite(config.slots, 0, 64, 48));
    this.spacing = finite(config.spacing, 8, 2000, 72) * widthScale;
    this.flightSeconds = finite(config.flightSeconds, 0.1, 5, 0.68);
    this.puffSeconds = finite(config.puffSeconds, 0.1, 5, 0.62);
    this.cycleSeconds = this.flightSeconds + this.puffSeconds + finite(config.pauseSeconds, 0, 5, 0.35);
    this.fallDistance = finite(config.fallDistance, 0, 80, 16) * widthScale;
    this.arcHeight = finite(config.arcHeight, 0, 60, 8) * widthScale;
    this.sideDistance = finite(config.sideDistance, 0, 80, 12) * widthScale;
    this.forwardDistance = finite(config.forwardDistance, 0, 80, 10) * widthScale;
    this.seed = Number(config.seed) >>> 0;
    this.plans = new Map();
  }

  /** Use the same occupancy for both paired roles, without changing their fixed allocation. */
  activeCount(path) {
    return Math.min(this.slots, Math.max(1, Math.ceil(path.totalLength / this.spacing)));
  }

  /**
   * Read a slot's stage and frozen birth plan. Low-discrepancy delays distribute
   * even a short beam's few slots over the cycle and avoid a single spray burst.
   */
  sample(index, elapsed, path) {
    const count = this.activeCount(path);
    if (!path.totalLength || index >= count) return { stage: "waiting" };
    const delay = ((index * 0.61803398875) % 1) * this.cycleSeconds;
    const age = elapsed - delay;
    if (age < 0) return { stage: "waiting" };
    const cycle = Math.floor(age / this.cycleSeconds), phase = age - cycle * this.cycleSeconds;
    let plan = this.plans.get(index);
    if (!plan || plan.cycle !== cycle) {
      plan = this.#createPlan(index, cycle, count, path);
      if (!plan) return { stage: "waiting" };
      this.plans.set(index, plan);
    }
    const stage = phase < this.flightSeconds ? "drop" : phase < this.flightSeconds + this.puffSeconds ? "ground" : "idle";
    return { stage, plan, flightProgress: Math.min(1, phase / this.flightSeconds),
      puffProgress: Math.max(0, Math.min(1, (phase - this.flightSeconds) / this.puffSeconds)) };
  }

  /** Return a parabolic projected position; its endpoint is exactly the cached ground reaction point. */
  position(plan, progress) {
    return { x: plan.origin.x + plan.delta.x * progress,
      y: plan.origin.y + plan.delta.y * progress - 4 * plan.arcHeight * progress * (1 - progress) };
  }

  /**
   * Sample the current path once at birth. Clip the complete projected arc to
   * canonical incident-side planes analytically, then retain it through motion.
   * Screen +Y represents the visual fall; this is not world elevation physics.
   */
  #createPlan(index, cycle, count, path) {
    const jitter = (this.#random(index, cycle, 1) - 0.5) * 0.6;
    const point = sampleBeamPath(path, (index + 0.5 + jitter) / count * path.totalLength);
    if (!point) return null;
    const side = (this.#random(index, cycle, 7) < 0.5 ? -1 : 1) * this.sideDistance * (0.65 + this.#random(index, cycle, 2) * 0.35);
    const forward = this.forwardDistance * (0.65 + this.#random(index, cycle, 3) * 0.35);
    const delta = { x: Math.cos(point.rotation) * forward + point.normal.x * side,
      y: Math.sin(point.rotation) * forward + point.normal.y * side + this.fallDistance };
    const arcHeight = this.arcHeight * (0.8 + this.#random(index, cycle, 4) * 0.4);
    const planes = segmentPlanes(path, path.segments[point.segmentIndex]);
    let fit = 1;
    for (const plane of planes) {
      const clearance = Math.max(0, dotDifference(point, plane.point, plane.normal));
      const linear = delta.x * plane.normal.x + delta.y * plane.normal.y - 4 * arcHeight * plane.normal.y;
      const quadratic = 4 * arcHeight * plane.normal.y;
      const minimum = minimumQuadratic(linear, quadratic);
      if (minimum < 0) fit = Math.min(fit, clearance / -minimum);
    }
    const origin = { x: point.x, y: point.y };
    const adjusted = { x: delta.x * fit, y: delta.y * fit };
    return { cycle, origin, delta: adjusted, arcHeight: arcHeight * fit, planes,
      landing: { x: origin.x + adjusted.x, y: origin.y + adjusted.y },
      phase: this.#random(index, cycle, 5) * Math.PI * 2,
      scale: 0.78 + this.#random(index, cycle, 6) * 0.44 };
  }

  /** Generate repeatable per-slot/cycle variation without consuming the engine's random stream. */
  #random(index, cycle, salt) {
    let value = this.seed ^ Math.imul(index + 1, 374761393) ^ Math.imul(cycle + 1, 668265263) ^ Math.imul(salt, 1274126177);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
  }
}

/** Minimum of linear*t + quadratic*t*t over the complete unit interval. */
function minimumQuadratic(linear, quadratic) {
  let minimum = Math.min(0, linear + quadratic);
  if (quadratic > 0) {
    const vertex = -linear / (2 * quadratic);
    if (vertex > 0 && vertex < 1) minimum = Math.min(minimum, linear * vertex + quadratic * vertex * vertex);
  }
  return minimum;
}

/** Bound material parameters before they enter timing or position arithmetic. */
function finite(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
