/**
 * One logical beam on this client, with an optional local effect. The path and
 * GM-owned Region follow the committed pose, even when this observer cannot see
 * the beam. Local drawing and audio can follow the prepared pose during Token animation.
 */
import { BeamPathCalculator } from "../geometry/BeamPathCalculator.js";
import { BeamRegionManager } from "../scene/BeamRegionManager.js";
import { BeamStyleRegistry } from "../rendering/BeamStyleRegistry.js";
import { DEFAULT_BEAM_STYLE } from "../utils/constants.js";
import { BeamWallContacts } from "./BeamWallContacts.js";
import { BeamAudioEffect } from "../audio/BeamAudioEffect.js";

export class BeamRuntime {
  /**
   * Keep one committed beam, contact history and optional local effect. No canvas resources are allocated here.
   */
  constructor(beam, tokenSource) {
    this.id = beam.id;
    this.beam = beam;
    this.tokenSource = tokenSource;
    this.path = null;
    this.effect = null;
    this.audio = null;
    this.visible = false;
    this.destroyed = false;
    this.visualKey = "";
    this.contacts = new BeamWallContacts();
  }

  /**
   * Recalculate committed geometry and wall contacts before Region synchronization and visual refresh.
   * A restored Scene seeds contacts silently; changing visibility only allocates or removes local effects.
   */
  async refresh({ beam = this.beam, tokenSource = this.tokenSource, visible, force = false, notifyContacts = true }) {
    if (this.destroyed) return;
    const key = JSON.stringify([beam, tokenSource]);
    const changed = force || key !== this.logicalKey;
    const oldStyle = this.beam?.style?.type;
    this.beam = beam;
    this.tokenSource = tokenSource;
    if (changed) {
      this.path = BeamPathCalculator.fromTokenSource(tokenSource, beam);
      this.logicalKey = key;
      this.contacts.update({ scene: canvas.scene, beam, tokenSource, path: this.path, notify: notifyContacts });
      if (this.destroyed) return;
      await BeamRegionManager.syncForBeam({
        beam, tokenSource, shapes: this.path.shapes, scene: canvas.scene
      });
      if (this.destroyed) return;
    }
    // Hearing uses native sound listeners and Levels, independently of whether
    // this observer's graphics policy allocates a visual effect for the beam.
    if (beam.audio?.enabled) {
      this.audio ??= new BeamAudioEffect(this.id);
      this.audio.refresh({ beam, tokenSource, path: this.path }, { force });
    } else {
      this.audio?.destroy(); this.audio = null;
    }
    this.visible = visible;
    if (!visible) {
      this.destroyVisuals();
      return;
    }
    if (oldStyle !== beam.style.type) this.destroyVisuals();
    const context = this.#context(this.path, tokenSource);
    if (!this.effect) {
      this.effect = context.styleClass.createEffect(context);
      try { await this.effect.create(); }
      catch (error) { this.destroyVisuals(); throw error; }
      if (this.destroyed || !this.visible) this.destroyVisuals();
    } else if (changed || this.effect.updatePath) {
      // Incremental materials also reconcile world appearance defaults. A shader
      // without updatePath is left alone when its logical state has not changed.
      await this.effect.refresh(context);
      if (this.destroyed || !this.visible) this.destroyVisuals();
    }
    this.visualKey = JSON.stringify(tokenSource);
  }

  /** Visual updates do not change the committed path or write Documents. */
  updateVisualSource(tokenSource) {
    const draw = this.visible && this.effect?.updatePath;
    if (this.destroyed || (!draw && !this.audio?.active)) return;
    const key = JSON.stringify(tokenSource);
    if (key === this.visualKey) return;
    const path = BeamPathCalculator.fromTokenSource(tokenSource, this.beam);
    if (draw) this.effect.updatePath(this.#context(path, tokenSource));
    this.audio?.refresh({ beam: this.beam, tokenSource, path });
    this.visualKey = key;
  }

  /**
   * Resolve style-owned appearance settings once and pair them with the supplied logical or interpolated path.
   */
  #context(path, tokenSource) {
    const styleClass = BeamStyleRegistry.get(this.beam.style?.type ?? DEFAULT_BEAM_STYLE);
    return {
      id: this.id, styleClass, beam: this.beam, tokenSource,
      path, points: path.points,
      config: styleClass.resolveConfig({ beam: this.beam, tokenSource })
    };
  }

  /**
   * Release only local drawing resources. Wall contacts and the persistent Region remain active.
   */
  destroyVisuals() {
    this.effect?.destroy();
    this.effect = null;
    this.visualKey = "";
  }

  /**
   * Forget local contact history silently and release the effect. Logical exits are requested by the manager first.
   */
  destroy() {
    this.destroyed = true;
    this.contacts.forget();
    this.audio?.destroy(); this.audio = null;
    this.destroyVisuals();
  }

  /**
   * Return a diagnostic snapshot without exposing live effect objects or changing beam state.
   */
  status() {
    // Keep the public diagnostic field names; the runtime's internal field is
    // called effect, while the API continues to report fx and hasFx.
    return {
      id: this.id, destroyed: this.destroyed, visible: this.visible,
      sourceLevel: this.tokenSource.levelId, hasFx: Boolean(this.effect),
      pointCount: this.path?.points.length ?? 0, segmentCount: this.path?.segments.length ?? 0,
      fx: this.effect?.status() ?? null,
      audio: this.audio?.status() ?? null
    };
  }
}
