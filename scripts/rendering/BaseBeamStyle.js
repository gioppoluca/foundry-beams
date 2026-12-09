/**
 * A style describes a material; it does not own a running canvas object.
 * Subclasses supply defaults and an effect factory. Particle and shader families
 * resolve their own material fields before the runtime creates an effect.
 */
export class BaseBeamStyle {
  static id = null;
  static label = null;
  static family = null;

  /**
   * Return fresh material defaults so instances cannot mutate a shared preset object.
   */
  static createDefaultConfig() {
    return {};
  }

  /**
   * Merge explicit Scene overrides into fresh defaults without changing either
   * input. Arrays are complete overrides, including an intentionally empty one.
   * The editor therefore saves only its current controls, never a preset snapshot.
   */
  static normalizeConfig(config = {}) {
    return foundry.utils.mergeObject(
      foundry.utils.deepClone(this.createDefaultConfig()),
      foundry.utils.deepClone(config),
      { inplace: false }
    );
  }

  /** Return a fresh runtime config. Never modify the Scene's stored definition. */
  static resolveConfig({ beam, tokenSource }) {
    return {
      ...this.normalizeConfig(beam.style?.config ?? {}),
      id: beam.id,
      type: this.id,
      elevation: tokenSource.elevation + Number(beam.elevationOffset ?? 0)
    };
  }

  /**
   * Require a concrete family to construct an effect from an already resolved context.
   */
  static createEffect(_context) {
    throw new Error(`${this.name}.createEffect must be implemented.`);
  }
}
