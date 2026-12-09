/**
 * Shared application operations for the public API and UI.
 * Commands contain IDs and data, never live Documents. Mutations use the elected
 * GM writer; local reads and visual refreshes do not require an RPC.
 */
import { BeamStore } from "../scene/BeamStore.js";
import { BeamRuntimeManager } from "./BeamRuntimeManager.js";
import { BeamCommands } from "./BeamCommands.js";
import { BeamCommandSocket } from "../integrations/BeamCommandSocket.js";
import { TokenBeamSource } from "../scene/TokenBeamSource.js";
import { logger } from "../utils/logger.js";
import { BeamStyleRegistry } from "../rendering/BeamStyleRegistry.js";
import { BeamSceneCopies } from "../scene/BeamSceneCopies.js";
import { BeamTokenReactionStore } from "../scene/BeamTokenReactionStore.js";

export const BeamService = {
  /** Configure one receiver through the same authenticated GM writer as beam definitions. */
  async configureTokenBeamReaction(reference, config, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return send(token.parent, "tokenReaction", { tokenUuid: token.uuid, config }, options);
  },
  /** Read current receiver settings from the owning Scene, including for Tokens with no emitted beam. */
  async getTokenBeamReaction(reference, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return BeamTokenReactionStore.get(token.parent, token.uuid);
  },
  /** Inspect this client's committed contacts; unviewed Scenes are explicitly marked unevaluated. */
  async getTokenBeamHits(reference, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return BeamRuntimeManager.tokenContacts.forToken(token);
  },
  /** Create a GM-configured beam for a live Token, TokenDocument or UUID on its owning Scene. */
  async createBeamForToken(reference, data = {}, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return send(token.parent, "create", { tokenUuid: token.uuid, data }, options);
  },
  /** Keep the TokenDocument entry point used by the configuration editor. */
  createBeamForTokenDocument(document, data = {}, options = {}) {
    return this.createBeamForToken(document, data, options);
  },
  /** Copy Scene-owned definitions after a native Token creation; structural writes still use the elected GM. */
  async copyTokenBeams(sourceReference, targetReference) {
    const source = await BeamCommands.token(sourceReference);
    const target = await BeamCommands.token(targetReference);
    return send(target.parent, "copyEmitter", { sourceTokenUuid: source.uuid, tokenUuid: target.uuid });
  },
  /**
   * Apply a GM patch without changing identity. The editor supplies a complete
   * style.config with replaceStyleConfig; ordinary API patches remain partial.
   */
  updateBeam(id, patch = {}, options = {}) {
    return send(sceneForBeam(id, options), "update", {
      beamId: id, patch, replaceStyleConfig: options.replaceStyleConfig === undefined ? false : options.replaceStyleConfig
    }, options);
  },
  /** Delete a definition and its derived Region during reconciliation. GM-only. */
  deleteBeam(id, options = {}) {
    return send(sceneForBeam(id, options), "delete", { beamId: id }, options);
  },
  /** Remove all definitions on a Scene through the shared writer. GM-only. */
  clearBeams(options = {}) {
    return send(options.scene ?? canvas.scene, "clear", {}, options);
  },
  /** Rebind a native Scene copy only on the active GM; other clients wait for the shared flag update. */
  async prepareScene(scene) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf || !BeamSceneCopies.needsRebind(scene)) return;
    return send(scene, "rebindScene");
  },
  /** Use the native creator identity for Scene creation, without replaying commands from persisted flags. */
  async handleSceneCreated(scene, _options, userId) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf || !BeamSceneCopies.needsRebind(scene)) return;
    if (!game.users.get(userId)?.isGM) throw new Error("Only a GM can configure copied Scene beams.");
    return this.prepareScene(scene);
  },
  /** Submit a bounded operation on one beam; the writer checks the requester's operational permissions. */
  controlBeam(id, operation, data = {}, options = {}) {
    return send(sceneForBeam(id, options), operation, { beamId: id, ...data }, options);
  },
  /** Submit a token-oriented operation against every beam of that live emitter. */
  async controlEmitter(reference, operation, data = {}, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return send(token.parent, operation, { tokenUuid: token.uuid, ...data }, options);
  },
  /** Read detached definitions locally for inspection and configuration. */
  getBeams(scene = canvas?.scene) {
    return BeamStore.getAll(BeamCommands.scene(scene));
  },
  /** Read one definition by stable ID, inferring the Scene from standard emitter-based IDs. */
  getBeam(id, options = {}) {
    return BeamStore.get(sceneForBeam(id, options), id);
  },
  /** Read every definition of a resolved emitter, including disabled beams. */
  async getBeamsForToken(reference, options = {}) {
    const token = await BeamCommands.token(reference, options.scene ? BeamCommands.scene(options.scene) : null);
    return BeamStore.getForToken(token.parent, token.uuid);
  },
  /** Describe a definition for macros without exposing a renderer instance. */
  getBeamState(id, options = {}) {
    const beam = this.getBeam(id, options);
    return beam ? stateOf(beam) : null;
  },
  /** Preserve the original state query while reporting mixed multi-beam emitters explicitly. */
  async getEmitterState(reference, options = {}) {
    const beams = await this.getBeamsForToken(reference, options);
    if (!beams.length) return null;
    const states = beams.map(stateOf), colors = new Set(states.map(beam => beam.colorHex));
    const enabled = states.some(beam => beam.enabled), active = states.some(beam => beam.active);
    const emitting = states.some(beam => beam.emitting);
    return { enabled, active, emitting, colorHex: colors.size === 1 ? states[0].colorHex : null,
      mixedEnabled: enabled && states.some(beam => !beam.enabled),
      mixedActive: active && states.some(beam => !beam.active), beams: states };
  },
  /** Reconcile this client's visuals without changing definitions or replaying wall automation. */
  refreshScene(scene = canvas?.scene, options = {}) {
    return BeamRuntimeManager.refreshFromScene(scene, options);
  },
  /** Follow a committed emitter snapshot after Foundry broadcasts its movement or rotation. */
  refreshTokenBeams(tokenSource, options = {}) {
    return BeamRuntimeManager.refreshTokenBeams(tokenSource, options);
  },
  /** Reconcile only receiver state after a settings change or Token creation. */
  refreshTokenContacts(scene = canvas?.scene) {
    return BeamRuntimeManager.refreshTokenContacts(scene);
  },
  /** Force a local emitter redraw for the original macro-facing force-update operation. */
  async forceUpdateEmitter(reference) {
    const token = await BeamCommands.token(reference);
    return this.refreshTokenBeams(TokenBeamSource.fromTokenDocument(token), { force: true });
  },
  /** Destroy local resources silently without deleting world definitions or Regions. */
  destroyLocalRenderers() {
    BeamRuntimeManager.destroyAll();
  },
  /** Re-register local beam audio through the documented native sound initialization hook. */
  restoreAudioSources() {
    BeamRuntimeManager.restoreAudioSources();
  },
  /** Release local contacts immediately; only the elected writer removes the emitter's definitions. */
  async handleTokenDeleted(tokenDocument) {
    BeamRuntimeManager.removeToken(tokenDocument);
    if (game.users.activeGM?.isSelf) {
      await send(tokenDocument.parent, "removeEmitter", { tokenUuid: tokenDocument.uuid });
    } else if (tokenDocument.parent.id === canvas.scene?.id) {
      await BeamRuntimeManager.refreshFromScene(tokenDocument.parent);
    }
  },
  /** Report local definitions and renderer state independently of socketlib readiness. */
  diagnostics() {
    const result = { foundryVersion: game.version, pixiVersion: PIXI.VERSION,
      canvasReady: Boolean(canvas?.ready), beams: BeamStore.getAll(canvas?.scene), rendering: BeamRuntimeManager.diagnostics() };
    logger.info("Diagnostics", result);
    return result;
  }
};

/** Convert a Scene reference into a serializable command envelope. */
function send(reference, op, data = {}, options = {}) {
  const scene = BeamCommands.scene(reference);
  return BeamCommandSocket.request({ op, sceneId: scene.id, ...data, refresh: options.refresh !== false });
}

/** Prefer an explicit Scene; standard beam IDs otherwise carry the owning Scene ID. */
function sceneForBeam(id, options) {
  const embeddedScene = typeof id === "string" ? /^Scene\.([^.]+)\.Token\./.exec(id)?.[1] : null;
  return BeamCommands.scene(options.scene ?? embeddedScene ?? canvas?.scene);
}

/** Describe one beam using data available to connected clients rather than local effect objects. */
function stateOf(beam) {
  const style = BeamStyleRegistry.get(beam.style.type);
  const config = style.normalizeConfig?.(beam.style.config ?? {}) ?? foundry.utils.mergeObject(
    style.createDefaultConfig?.() ?? {}, beam.style.config ?? {}, { inplace: false });
  const tint = config.colorHex ?? beam.metadata?.colorHex ?? config.shader?.color
    ?? (config.baseLine?.enabled !== false ? config.baseLine?.color : null)
    ?? config.beamLayers?.[0]?.color ?? config.baseLine?.color ?? null;
  const colorHex = typeof tint === "number" ? `#${(tint & 0xffffff).toString(16).padStart(6, "0")}` : tint;
  return { id: beam.id, originTokenUuid: beam.originTokenUuid, enabled: beam.enabled !== false,
    active: beam.active !== false, emitting: beam.enabled !== false && beam.active !== false, angleOffset: beam.angleOffset,
    colorHex, style: beam.style.type };
}
