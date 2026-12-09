/** V14 lifecycle. Definitions synchronize through Scene flags on every client. */
import { TokenAttachedWall } from "./scene/TokenAttachedWall.js";
import { MODULE_ID, FLAGS_KEY } from "./utils/constants.js";
import { logger } from "./utils/logger.js";
import { registerSettings } from "./settings.js";
import { BeamService } from "./core/BeamService.js";
import { BeamApi } from "./api.js";
import { TokenBeamSource } from "./scene/TokenBeamSource.js";
import { TokenBeamHudMarker } from "./scene/TokenBeamHudMarker.js";
import { BeamTokenCopies } from "./scene/BeamTokenCopies.js";
import { BeamStore } from "./scene/BeamStore.js";
import { BeamSceneCopies } from "./scene/BeamSceneCopies.js";
import { BeamTurnAutomation } from "./integrations/BeamTurnAutomation.js";
import { injectBeamTokenConfigTab } from "./ui/token-sheet.js";
import { injectBeamTokenHud } from "./ui/token-hud.js";
import { injectBeamWallConfigButton } from "./ui/wall-sheet.js";
import { initBeamsHoverHud, resetBeamHoverHud, refreshBeamHoverHud } from "./ui/hover-hud.js";
import { BeamReactions } from "./integrations/BeamReactions.js";
import { TOKEN_REACTIONS_KEY } from "./scene/BeamTokenReactionStore.js";
import { MattIntegration } from "./integrations/MattIntegration.js";
import { BeamCommandSocket } from "./integrations/BeamCommandSocket.js";
import { BeamStyleRegistry } from "./rendering/BeamStyleRegistry.js";
import { refreshOpenBeamHuds, closeBeamHuds } from "./ui/HudDialApp.js";
import { refreshBeamTokenHud, clearBeamTokenHud } from "./ui/token-hud.js";

/**
 * Refresh the viewed Scene when its canvas is ready and report a rejected reconciliation.
 */
function refresh(force = false) {
  if (canvas.ready) return BeamService.refreshScene(canvas.scene, { force })
    .catch(error => logger.error("Scene refresh failed", error));
}

/**
 * Wire Foundry lifecycle, document updates, configuration windows and wall reaction listeners.
 * Document hooks drive committed paths; wall hooks enqueue actions without awaiting user macros.
 */
export function registerHooks() {
  TokenAttachedWall.registerHooks();
  Hooks.once("init", () => {
    registerSettings();
    BeamStyleRegistry.registerDefaults();
    game.modules.get(MODULE_ID).api = BeamApi;
    Hooks.callAll(`${MODULE_ID}.registerStyles`, BeamApi);
  });
  Hooks.once("socketlib.ready", () => BeamCommandSocket.register());
  Hooks.on("updateUser", (user, changes, options, userId) => BeamCommandSocket.observeUserUpdate(user, changes, options, userId));
  Hooks.once("setup", async () => {
    if (!game.settings.get(MODULE_ID, "useProviderStyles")) return;
    const provider = game.modules.get("foundry-beams-styles");
    if (!provider?.active || typeof provider.api?.registerAll !== "function") return;
    try { await provider.api.registerAll(MODULE_ID); }
    catch (error) { logger.warn("External style provider registration failed", { error: error.message }); }
  });
  Hooks.once("ready", () => {
    BeamCommandSocket.register();
    MattIntegration.register();
    initBeamsHoverHud();
    BeamTokenCopies.prepareWorld().catch(error => logger.error("Beam copy identities could not be prepared", error));
    logger.info("Ready — V14 beam styles and particle backends");
  });
  Hooks.on("canvasReady", async () => {
    try {
      await BeamService.prepareScene(canvas.scene);
      await TokenBeamHudMarker.syncScene(canvas.scene);
      return refresh(true);
    } catch (error) {
      logger.error("Scene beam preparation failed", error);
      ui.notifications?.error("Copied Scene beams could not be linked. Check the Scene's emitter data before retrying.");
    }
  });
  Hooks.on("preCreateScene", scene => BeamSceneCopies.prepareCreate(scene));
  Hooks.on("createScene", (scene, options, userId) => BeamService.handleSceneCreated(scene, options, userId)
    .catch(error => {
      logger.error("Copied Scene beams could not be linked", { sceneId: scene.id, error: error.message });
      ui.notifications?.error("Copied Scene beams could not be linked: " + error.message);
    }));
  Hooks.on("preMoveToken", (document, movement) => {
    // Keep configured emitters facing their chosen direction while walking.
    // This changes only the documented movement option, never the Token pose,
    // explicit manual rotations, waypoints, or movement acceptance.
    if (movement && document.parent?.tokens && BeamStore.hasForToken(document.parent, document.uuid)) movement.autoRotate = false;
  });
  // Native V14 hooks provide source objects before paste and the server-authored
  // creator after creation. Only the active GM copies Scene-owned definitions.
  Hooks.on("pasteToken", (objects, data, options) => BeamTokenCopies.preparePaste(objects, data, options));
  Hooks.on("preCreateToken", (document, data) => BeamTokenCopies.prepareCreate(document, data));
  Hooks.on("createToken", async (document, options, userId) => {
    await BeamTokenCopies.created(document, options, userId);
    return BeamService.refreshTokenContacts(document.parent).catch(error => logger.error("Token receiver creation refresh failed", error));
  });
  Hooks.on("canvasTearDown", () => {
    BeamReactions.reset();
    closeBeamHuds();
    clearBeamTokenHud();
    resetBeamHoverHud();
    BeamService.destroyLocalRenderers();
  });
  for (const contact of ["wall-enter", "wall-exit", "token-enter", "token-exit"]) {
    Hooks.on(`${MODULE_ID}.${contact}`, event => BeamReactions.enqueue(event));
  }
  // Foundry broadcasts Document changes. Each client rebuilds only its own FX.
  Hooks.on("updateScene", (scene, changes) => {
    if (scene.id !== canvas.scene?.id) return;
    const prefix = "flags." + MODULE_ID + "." + FLAGS_KEY;
    if (Object.keys(foundry.utils.flattenObject(changes)).some(key =>
      key === prefix || key.startsWith(prefix + ".") || key === "flags." + MODULE_ID + ".-=" + FLAGS_KEY)) {
      refreshOpenBeamHuds(scene);
      refreshBeamTokenHud(scene);
      refreshBeamHoverHud(scene);
      return refresh();
    }
    const receivers = "flags." + MODULE_ID + "." + TOKEN_REACTIONS_KEY;
    if (Object.keys(foundry.utils.flattenObject(changes)).some(key => key === receivers || key.startsWith(receivers + "."))) {
      return BeamService.refreshTokenContacts(scene).catch(error => logger.error("Token receiver settings refresh failed", error));
    }
  });
  for (const hook of ["createLevel", "updateLevel", "deleteLevel"]) {
    Hooks.on(hook, level => { if (level.parent?.id === canvas.scene?.id) return refresh(true); });
  }
  for (const hook of ["createWall", "updateWall", "deleteWall"]) {
    Hooks.on(hook, wall => { if (wall.parent?.id === canvas.scene?.id) return refresh(true); });
  }
  Hooks.on("controlToken", () => refresh());
  Hooks.on("initializeSoundSources", () => BeamService.restoreAudioSources());
  Hooks.on("renderTokenConfig", injectBeamTokenConfigTab);
  Hooks.on("combatTurnChange", (combat, prior, current) => BeamTurnAutomation.onTurnChange(combat, prior, current));
  Hooks.on("updateCombat", (combat, changes) => BeamTurnAutomation.onCombatUpdate(combat, changes));
  Hooks.on("renderTokenHUD", injectBeamTokenHud);
  // This is a cancellable MATT hook. A skipped registration must not stop other modules' adapters.
  Hooks.on("setupTileActions", matt => { MattIntegration.register(matt); });
  Hooks.on("renderWallConfig", injectBeamWallConfigButton);
  Hooks.on("updateToken", (doc, changes = {}) => {
    refreshOpenBeamHuds(doc.parent, doc.id);
    refreshBeamTokenHud(doc.parent);
    refreshBeamHoverHud(doc.parent);
    const relevant = new Set(["x", "y", "rotation", "elevation", "level", "width", "height", "depth", "shape"]);
    if (!Object.keys(foundry.utils.flattenObject(changes)).some(key => relevant.has(key))) return;
    return BeamService.refreshTokenBeams(TokenBeamSource.fromTokenDocument(doc, changes))
      .catch(error => logger.error("Token beam refresh failed", error));
  });
  Hooks.on("deleteToken", doc => {
    refreshOpenBeamHuds(doc.parent, doc.id);
    refreshBeamTokenHud(doc.parent);
    refreshBeamHoverHud(doc.parent);
    return BeamService.handleTokenDeleted(doc).catch(error => logger.error("Token beam cleanup failed", error));
  });
}
