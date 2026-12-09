/**
 * Module settings. The particle-engine default is shared by the world; debug
 * logging is a separate per-client choice.
 */
import { MODULE_ID } from "./utils/constants.js";
import { BeamRuntimeManager } from "./core/BeamRuntimeManager.js";
import { logger } from "./utils/logger.js";

/**
 * Registers Foundry settings used by this module.
 */
export function registerSettings() {
  game.settings.register(MODULE_ID, "useProviderStyles", {
    name: "Load external beam style provider", hint: "Register current style classes from the active foundry-beams-styles module on every client.",
    scope: "world", config: true, type: Boolean, default: true, requiresReload: true
  });
  game.settings.register(MODULE_ID, "developmentMode", {
    name: "foundry-beams.settings.developmentMode.name",
    hint: "foundry-beams.settings.developmentMode.hint",
    scope: "world", config: true, type: Boolean, default: false, requiresReload: true
  });
  game.settings.register(MODULE_ID, "particleBackend", {
    name: "foundry-beams.settings.particleBackend.name",
    hint: "foundry-beams.settings.particleBackend.hint",
    scope: "world", config: true, type: String, default: "particle-generator",
    choices: { "particle-generator": "ParticleGenerator (Foundry V14)", pixi: "PIXI custom" },
    onChange: () => {
      if (!canvas.ready) return;
      return BeamRuntimeManager.refreshFromScene(canvas.scene)
        .catch(error => logger.error("Particle backend refresh failed", error));
    }
  });
  game.settings.register(MODULE_ID, "debug", {
    name: game.i18n.localize("foundry-beams.settings.debug.name"),
    hint: game.i18n.localize("foundry-beams.settings.debug.hint"),
    scope: "client",
    config: true,
    type: Boolean,
    default: false
  });
}
