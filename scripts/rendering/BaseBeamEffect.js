/**
 * Local canvas effect contract. Constructors store context only; create() owns
 * resource allocation. Effects must never write Scene, Token or Region data.
 *
 * Incremental effects may also implement updatePath(context). Its presence lets
 * the runtime follow a prepared Token pose without rebuilding the effect.
 */
export class BaseBeamEffect {
  /**
   * Store the initial rendering context. Subclasses allocate containers, textures and tickers in create().
   */
  constructor(context = {}) {
    this.root = null;
    this.destroyed = false;
    this._setContext(context);
  }

  /** Update references without cloning paths, textures or style classes. */
  _setContext(context) {
    this.context = { ...this.context, ...context };
    this.id = this.context.id ?? this.context.beam?.id ?? foundry.utils.randomID();
    this.beam = this.context.beam ?? null;
    this.tokenSource = this.context.tokenSource ?? null;
    this.path = this.context.path ?? null;
    this.points = this.context.points ?? this.path?.points ?? [];
    this.styleClass = this.context.styleClass ?? null;
    this.config = this.context.config ?? {};
  }

  /**
   * Require each effect implementation to allocate its own local resources after construction.
   */
  async create() {
    throw new Error(`${this.constructor.name}.create must be implemented.`);
  }

  /** Default refresh for effects that rebuild when their committed pose changes. */
  async refresh(context) {
    if (this.destroyed) return this;
    this.destroy();
    this._setContext(context);
    this.destroyed = false;
    return this.create();
  }

  /**
   * Detach and destroy owned display objects once, preserving shared texture resources.
   */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root?.parent?.removeChild(this.root);
    this.root?.destroy({ children: true, texture: false, baseTexture: false });
    this.root = null;
  }

  /**
   * Describe the effect family and lifecycle state for public diagnostics.
   */
  status() {
    return {
      id: this.id, destroyed: this.destroyed,
      type: this.styleClass?.id ?? null,
      family: this.styleClass?.family ?? null
    };
  }
}
