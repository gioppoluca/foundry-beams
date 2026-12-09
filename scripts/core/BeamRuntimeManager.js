/**
 * One logical instance per beam on every client. Level eligibility controls FX
 * allocation only; Regions and collision paths are independent of the observer.
 */
import { BeamRuntime } from "./BeamRuntime.js";
import { BeamStore } from "../scene/BeamStore.js";
import { TokenBeamSource } from "../scene/TokenBeamSource.js";
import { BeamRegionManager } from "../scene/BeamRegionManager.js";
import { BeamVisibility } from "../rendering/BeamVisibility.js";
import { BeamSceneCopies } from "../scene/BeamSceneCopies.js";
import { BeamTokenContacts } from "./BeamTokenContacts.js";
import { logger } from "../utils/logger.js";

class BeamRuntimeManagerImpl {
  /**
   * Initialize client-local runtime ownership, the serialized refresh queue and the cold-load restoration marker.
   */
  constructor() {
    this.runtimes = new Map();
    this.sceneId = null;
    this.epoch = 0;
    this.queue = Promise.resolve();
    this.ticker = null;
    this.visibility = null;
    this.restored = false;
    this.tokenContacts = new BeamTokenContacts();
  }

  // An epoch invalidates queued work when the viewed scene is torn down.
  #enqueue(action) {
    const epoch = this.epoch;
    const result = this.queue.catch(() => {}).then(async () => {
      if (epoch !== this.epoch) return;
      await action(epoch);
    });
    this.queue = result;
    return result;
  }

  /**
   * Reconcile enabled definitions with local runtimes. Logical removals release wall and Token contacts;
   * the first complete pass restores existing contacts without replaying world actions.
   */
  refreshFromScene(scene = canvas.scene, { force = false } = {}) {
    if (!scene || !canvas.ready || scene.id !== canvas.scene?.id) return Promise.resolve();
    // A native copy still contains source UUIDs until the GM commits its rebind.
    // Do not delete copied Regions or allocate effects against those stale links.
    if (BeamSceneCopies.needsRebind(scene)) {
      if (this.sceneId || this.runtimes.size) this.destroyAll();
      return Promise.resolve();
    }
    if (this.sceneId !== scene.id) {
      this.destroyAll();
      this.sceneId = scene.id;
      this.#startTicker();
    }
    return this.#enqueue(async epoch => {
      const beams = BeamStore.getAll(scene);
      const definitions = new Map(beams.map(beam => [beam.id, beam]));
      const wanted = new Set(beams.filter(beam => beam.enabled !== false && beam.active !== false).map(beam => beam.id));
      this.visibility = BeamVisibility.context(scene);
      for (const id of this.runtimes.keys()) {
        if (!wanted.has(id)) this.destroyBeam(id, { reason: definitions.has(id) ? "disabled" : "deleted" });
      }
      if (epoch !== this.epoch) return;
      await BeamRegionManager.clearInactive(scene, beams);
      if (epoch !== this.epoch) return;
      for (const beam of beams) {
        if (epoch !== this.epoch) return;
        if (beam.enabled === false || beam.active === false) continue;
        const tokenSource = TokenBeamSource.fromBeam(scene, beam);
        if (!tokenSource) {
          this.destroyBeam(beam.id, { reason: "emitter-deleted" });
          if (epoch !== this.epoch) return;
          await BeamRegionManager.clearForBeam({ scene, beam });
          continue;
        }
        await this.#update(beam, tokenSource, force, epoch);
      }
      if (epoch === this.epoch) {
        this.tokenContacts.update(scene, this.runtimes.values(), { notify: this.restored });
        this.restored = true;
      }
    });
  }

  /**
   * Refresh committed paths belonging to one emitter after a Token update.
   * If this client has not restored the Scene yet, perform that restoration first.
   */
  refreshTokenBeams(source, { force = false } = {}) {
    const scene = canvas.scene;
    if (!canvas.ready || source.sceneId !== scene?.id) return Promise.resolve();
    if (BeamSceneCopies.needsRebind(scene)) return Promise.resolve();
    if (this.sceneId !== scene.id) return this.refreshFromScene(scene, { force });
    return this.#enqueue(async epoch => {
      this.visibility = BeamVisibility.context(scene);
      for (const beam of BeamStore.getForToken(scene, source.uuid)) {
        if (epoch !== this.epoch) return;
        if (beam.enabled !== false && beam.active !== false) await this.#update(beam, source, force, epoch);
      }
      // The moved Token may also receive another emitter's beam. Its hit set
      // uses the existing committed paths; stationary emitters need no retrace.
      if (epoch === this.epoch) this.tokenContacts.update(scene, this.runtimes.values(), { notify: this.restored });
    });
  }

  /** Refresh receiver flags or a newly created Token without rebuilding beam paths, Regions or effects. */
  refreshTokenContacts(scene = canvas.scene) {
    if (!scene || !canvas.ready || scene.id !== canvas.scene?.id || BeamSceneCopies.needsRebind(scene)) return Promise.resolve();
    if (this.sceneId !== scene.id || !this.restored) return this.refreshFromScene(scene);
    return this.#enqueue(async () => this.tokenContacts.update(scene, this.runtimes.values(), { notify: this.restored }));
  }

  /**
   * Create or refresh one runtime and isolate rendering failures from other beams.
   * Only restored scenes publish contact transitions; an epoch change cancels obsolete work.
   */
  async #update(beam, source, force, epoch) {
    let runtime = this.runtimes.get(beam.id);
    if (!runtime) {
      runtime = new BeamRuntime(beam, source);
      // Own in-flight instances so teardown can cancel their creation.
      this.runtimes.set(beam.id, runtime);
    }
    try {
      await runtime.refresh({
        beam, tokenSource: source,
        visible: BeamVisibility.allows(source, this.visibility), force, notifyContacts: this.restored
      });
    } catch (error) {
      logger.error("Beam refresh failed", { id: beam.id, error: error.message });
      runtime.destroyVisuals();
    }
    if (epoch !== this.epoch) runtime.destroy();
  }

  /**
   * Watch observer Level changes and follow prepared Token poses for effects with updatePath.
   * This loop never publishes contact events or writes committed beam data.
   */
  #startTicker() {
    const ticker = canvas.app.ticker;
    // One callback owns observer changes and prepared-pose tracking; gameplay
    // contacts are updated only by serialized committed-path reconciliation.
    const callback = () => {
      if (!canvas.ready || canvas.scene?.id !== this.sceneId) return;
      const context = BeamVisibility.context(canvas.scene);
      if (context.key !== this.visibility?.key) {
        this.visibility = context;
        // Suppress old FX immediately; allocation/re-entry is serialized.
        for (const runtime of this.runtimes.values()) {
          if (!BeamVisibility.allows(runtime.tokenSource, context)) {
            runtime.visible = false;
            runtime.destroyVisuals();
          }
        }
        this.refreshFromScene(canvas.scene).catch(error => logger.error("Visibility refresh failed", error));
      }
      const sources = new Map();
      for (const runtime of this.runtimes.values()) {
        if (!(runtime.visible && runtime.effect?.updatePath) && !runtime.audio?.active) continue;
        const tokenId = runtime.tokenSource.id;
        if (!sources.has(tokenId)) {
          sources.set(tokenId, TokenBeamSource.fromBeam(canvas.scene, runtime.beam, { visual: true }));
        }
        const source = sources.get(tokenId);
        if (!source) continue;
        if (runtime.visible && !BeamVisibility.allows(source, context)) {
          runtime.visible = false;
          runtime.destroyVisuals();
          if (!runtime.audio?.active) continue;
        }
        try { runtime.updateVisualSource(source); }
        catch (error) {
          runtime.destroyVisuals();
          logger.error("Beam animation failed", { id: runtime.id, error: error.message });
        }
      }
    };
    ticker.add(callback, undefined, PIXI.UPDATE_PRIORITY.HIGH);
    this.ticker = { ticker, callback };
  }

  /**
   * Optionally publish final logical exits, then destroy and forget one local runtime.
   * Omitting reason performs silent resource cleanup.
   */
  destroyBeam(id, { reason } = {}) {
    const runtime = this.runtimes.get(id);
    if (reason) runtime?.contacts.release(reason);
    if (reason) this.tokenContacts.releaseBeam(id, reason);
    runtime?.destroy();
    this.runtimes.delete(id);
  }

  /** End an emitter's logical contacts before its definitions are removed by the GM. */
  removeToken(tokenDocument) {
    if (tokenDocument.parent?.id !== this.sceneId) return;
    for (const [id, runtime] of this.runtimes) {
      if (runtime.beam.originTokenUuid !== tokenDocument.uuid) continue;
      runtime.contacts.tokenDocument = tokenDocument;
      this.destroyBeam(id, { reason: "emitter-deleted" });
    }
    this.tokenContacts.removeToken(tokenDocument);
  }

  /** Local teardown must not remove or empty persistent world Regions. */
  destroyAll() {
    ++this.epoch;
    if (this.ticker) this.ticker.ticker.remove(this.ticker.callback);
    this.ticker = null;
    for (const runtime of this.runtimes.values()) runtime.destroy();
    this.runtimes.clear();
    this.tokenContacts.forget();
    this.sceneId = null;
    this.visibility = null;
    this.restored = false;
    this.queue = Promise.resolve();
  }

  /** Restore only local audio after Foundry rebuilds its native sound-source collection. */
  restoreAudioSources() {
    if (!canvas.ready || this.sceneId !== canvas.scene?.id) return;
    for (const runtime of this.runtimes.values()) runtime.audio?.restore();
  }

  /** The diagnostic payload keeps its public names independently of class names. */
  diagnostics() {
    return {
      sceneId: this.sceneId, observer: this.visibility,
      logicalBeamCount: this.runtimes.size,
      visibleBeamCount: [...this.runtimes.values()].filter(runtime => runtime.visible).length,
      tokenContactCount: this.tokenContacts.contacts.size,
      activeRenderers: [...this.runtimes.values()].map(runtime => runtime.status())
    };
  }
}

export const BeamRuntimeManager = new BeamRuntimeManagerImpl();
