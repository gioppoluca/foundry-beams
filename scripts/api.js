/**
 * Public macro API. ID-based operations address one beam; emitter operations
 * address all beams on a Token. Original names adapt to the same service rather
 * than keeping a second implementation or the old token-backed renderer.
 */
import { configureWallDeflection } from "./scene/BeamWallOptics.js";
import { BeamService } from "./core/BeamService.js";
import { BeamStyleRegistry } from "./rendering/BeamStyleRegistry.js";
import { BeamCommands } from "./core/BeamCommands.js";
import { openHudDialAppForToken } from "./ui/HudDialApp.js";

/** Keep the familiar enum keys while pointing at current supported particle materials. */
export const BeamVisualStyle = Object.freeze({ LASER: "laser-particle", LIGHTNING: "lightning-particle" });

export const BeamApi = {
  BeamVisualStyle,
  /** GM-only partial optical configuration for a live Wall UUID. */
  configureWallDeflection(uuid, config = {}) { return configureWallDeflection(uuid, config); },
  /** Create a GM-configured beam for a live Token, TokenDocument, UUID or Scene-local ID. */
  createBeamForToken(token, data = {}, options = {}) { return BeamService.createBeamForToken(token, data, options); },
  /** Use the same creation path when a caller holds a TokenDocument. */
  createBeamForTokenDocument(token, data = {}, options = {}) { return BeamService.createBeamForTokenDocument(token, data, options); },
  /** Apply a GM-only patch; options.replaceStyleConfig replaces the supplied material config instead of merging it. */
  updateBeam(id, patch = {}, options = {}) { return BeamService.updateBeam(id, patch, options); },
  /** Delete a definition; setBeamEnabled switches it off without removing configuration. */
  deleteBeam(id, options = {}) { return BeamService.deleteBeam(id, options); },
  /** Delete every definition on the selected Scene. GM-only. */
  clearBeams(options = {}) { return BeamService.clearBeams(options); },
  /** Rebuild this client's viewed-Scene effects without changing persisted definitions. */
  refreshScene(scene = canvas?.scene, options = {}) { return BeamService.refreshScene(scene, options); },
  /** Inspect local geometry and renderer diagnostics. */
  diagnostics() { return BeamService.diagnostics(); },
  /** Read a detached definition synchronously by beam ID. */
  getBeam(id, options = {}) { return BeamService.getBeam(id, options); },
  /** Read detached Scene definitions, including disabled beams. */
  getBeams(options = {}) { return BeamService.getBeams(options.scene ?? canvas?.scene); },
  /** Read every beam for a resolved emitter; UUID resolution makes this query asynchronous. */
  getBeamsForToken(token, options = {}) { return BeamService.getBeamsForToken(token, options); },
  /** Read a compact enabled/color/style state for one beam. */
  getBeamState(id, options = {}) { return BeamService.getBeamState(id, options); },
  /** Read incoming beam hits on the viewed Scene, independently of graphical visibility or receiver automation. */
  getTokenBeamHits(token, options = {}) { return BeamService.getTokenBeamHits(token, options); },
  /** Read complete enter/exit receiver settings without changing the token or the world. */
  getTokenBeamReaction(token, options = {}) { return BeamService.getTokenBeamReaction(token, options); },
  /** Replace receiver settings on the active GM; only GM callers may configure reaction targets. */
  configureTokenBeamReaction(token, config, options = {}) { return BeamService.configureTokenBeamReaction(token, config, options); },
  /** Open the local controls for a live emitter; opening a window does not grant control permission. */
  async openHudForToken(reference) {
    const token = await BeamCommands.token(reference);
    if (!token.object || token.parent.id !== canvas.scene?.id) throw new Error("View the emitter's Scene before opening its HUD.");
    return openHudDialAppForToken(token.object);
  },
  /** Set operational state while retaining configuration and Region behaviors. */
  setBeamEnabled(id, enabled, options = {}) { return BeamService.controlBeam(id, "enabled", { enabled }, options); },
  /** Toggle against the writer's current state, not a client's stale copy. */
  toggleBeam(id, options = {}) { return BeamService.controlBeam(id, "toggle", {}, options); },
  /** Set emission separately from the definition's enabled switch. Both switches must be on to draw. */
  setBeamActive(id, active, options = {}) { return BeamService.controlBeam(id, "active", { active }, options); },
  /** Toggle only activation, preserving the independent enabled state. */
  toggleBeamActivation(id, options = {}) { return BeamService.controlBeam(id, "toggleActive", {}, options); },
  /** Toggle effective emission like the player power button; restarting sets both switches on. */
  toggleBeamEmission(id, options = {}) { return BeamService.controlBeam(id, "power", {}, options); },
  /** Set an RGB tint; public puzzle users remain limited to the configured palette. */
  setBeamColor(id, colorHex, options = {}) { return BeamService.controlBeam(id, "color", { colorHex }, options); },
  /** Advance the configured palette once on the GM's current index. */
  cycleBeamColor(id, options = {}) { return BeamService.controlBeam(id, "nextColor", {}, options); },
  /** Set an absolute Foundry heading, with zero pointing down; the Token itself is unchanged. */
  rotateBeamTo(id, degrees, options = {}) { return BeamService.controlBeam(id, "rotateTo", { degrees }, options); },
  /** Add a relative angle to one beam without rotating its emitter or siblings. */
  rotateBeamBy(id, degrees, options = {}) { return BeamService.controlBeam(id, "rotateBy", { degrees }, options); },
  /** Set a relative emitter offset instead of an absolute canvas heading. */
  setBeamAngleOffset(id, degrees, options = {}) { return BeamService.controlBeam(id, "angleOffset", { degrees }, options); },
  /** Advance one configured rotation step against the writer's current angle. */
  stepBeamRotation(id, options = {}) { return BeamService.controlBeam(id, "stepRotation", {}, options); },
  /** Set one beam's material, or apply the original Token-oriented signature to every emitted beam. */
  setBeamStyle(target, type, options = {}) {
    const styleType = BeamVisualStyle[type] ?? (type === "laser" || type === "laserSeq" ? "laser-particle" : type);
    return isEmitter(target) ? BeamService.controlEmitter(target, "tokenStyle", { styleType }, options)
      : BeamService.controlBeam(target, "style", { styleType }, options);
  },
  /** Rotate the actual emitter Token to an absolute Foundry heading, moving all its beams. */
  rotateEmitterTo(token, rotation, options = {}) { return BeamService.controlEmitter(token, "rotateEmitter", { rotation }, options); },
  /** Rotate the emitter relative to its current committed heading. */
  rotateEmitterBy(token, rotation, options = {}) { return BeamService.controlEmitter(token, "rotateEmitter", { rotation, relative: true }, options); },
  /** Enable all configured emitter beams; no original token-backed data is imported. */
  enableBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenEnabled", { enabled: true }, options); },
  /** Switch every emitter beam off while retaining definitions for later enabling. */
  disableBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenEnabled", { enabled: false }, options); },
  /** Set every emitter beam's color through the same validated operational command. */
  updateBeamColorById(token, colorHex, options = {}) { return BeamService.controlEmitter(token, "tokenColor", { colorHex }, options); },
  /** Preserve the original state query, explicitly reporting mixed multi-beam states. */
  getBeamStateById(token, options = {}) { return BeamService.getEmitterState(token, options); },
  /** Preserve original absolute-rotation semantics on the Token and every emitted beam. */
  rotateBeamByIdTo(token, rotation, options = {}) { return BeamService.controlEmitter(token, "rotateEmitter", { rotation }, options); },
  /** Preserve original relative-rotation semantics on the Token, not its first beam. */
  rotateBeamByIdOf(token, rotation, options = {}) { return BeamService.controlEmitter(token, "rotateEmitter", { rotation, relative: true }, options); },
  /** Switch all emitter beams off if any is on, otherwise switch all on. */
  toggleBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenEnabled", {}, options); },
  /** Activate every emitter beam without changing the independent enabled switch. */
  activateBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenActive", { active: true }, options); },
  /** Retain the original spelling and deactivate emission without disabling definitions. */
  disactivateBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenActive", { active: false }, options); },
  /** Deactivate all if any is active, otherwise activate all; preserve each enabled switch. */
  toggleActivationBeamById(token, options = {}) { return BeamService.controlEmitter(token, "tokenActive", {}, options); },
  /** Force a local emitter redraw without a redundant graphical broadcast. */
  forceUpdateBeamById(token) { return BeamService.forceUpdateEmitter(token); },
  /** Preserve the original combined heading/color/dial-index operation with bounded fields. */
  updateHud(token, colorHex, rotation, hudColorStep, hudRotationStep, options = {}) {
    return BeamService.controlEmitter(token, "tokenHud", { colorHex, rotation, hudColorStep, hudRotationStep }, options);
  },
  /** Register a current style class locally; every client must load its implementation from module code. */
  registerExternalStyle(styleClass) { return BeamStyleRegistry.register(styleClass); },
  /** Register current style classes; original per-segment renderer objects are unsupported. */
  registerExternalStyles(classes) { return Array.from(classes, style => BeamStyleRegistry.register(style)); },
  /** List registered material IDs, labels and families for macro selection. */
  getStyles() { return BeamStyleRegistry.list(); }
};

/** Distinguish the original Token-style signature from beam IDs carrying an ordinal suffix. */
function isEmitter(reference) {
  return Boolean(reference && typeof reference === "object")
    || (typeof reference === "string" && /^Scene\.[^.]+\.Token\.[^.:]+$/.test(reference));
}
