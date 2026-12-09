/** Shared V14 primary adapter: getter-only sorting properties stay read-only. */
export class BeamCanvas {
  /** Keep optical effects above token artwork without changing physical elevation. */
  static get sortLayer() {
    return foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS.TOKENS + 1;
  }

  /** Set ordering on a module-owned native generator container (inherited getter-only property). */
  static configureParticleOrder(container) {
    Object.defineProperty(container, "sortLayer", {
      configurable: true,
      get: () => BeamCanvas.sortLayer
    });
  }

  /**
   * Create a primary-layer container whose read-only sort getters report this beam's elevation.
   */
  static createRoot({ id, elevation }) {
    const Primary = foundry.canvas.primary.PrimaryCanvasParticleContainer;
    class BeamRoot extends Primary {
      /**
       * Expose the beam elevation through Foundry's primary-object sorting contract.
       */
      get elevation() { return this.beamElevation ?? 0; }
      /**
       * Keep beams at a stable secondary sort value within their elevation.
       */
      get sort() { return 0; }
      /**
       * Draw above Token images at the same elevation, below weather.
       */
      get sortLayer() { return BeamCanvas.sortLayer; }
      /**
       * Leave primary ordering to elevation and sort instead of assigning to a getter-only property.
       */
      get zIndex() { return 0; }
    }
    const root = new BeamRoot();
    root.beamElevation = elevation;
    root.name = "foundry-beams." + id;
    this.attachToPrimary(root);
    return root;
  }

  /**
   * Attach the root to the viewed canvas and immediately reconcile primary draw order.
   */
  static attachToPrimary(root) {
    canvas.primary.addChild(root);
    canvas.primary.sortChildren();
    return canvas.primary;
  }
}
