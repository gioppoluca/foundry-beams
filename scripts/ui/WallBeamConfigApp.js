import { normalizeReceiverFilter, prepareReceiverFilter, readReceiverFilter } from "../scene/BeamReceiverFilter.js";
/** V14 wall behavior editor. */
import { MODULE_ID } from "../utils/constants.js";
import { isTransparentBeamWall } from "../scene/BeamWallOptics.js";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const DEFAULT_WALL_BEAM_CONFIG = {
  isDeflector: false, deflectionAngle: 30, isMirror: false, isReactive: false, macro: "", isReactiveExit: false, macroExit: ""
};

export class WallBeamConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "foundry-beams-wall-config-{id}",
      tag: "form",
      form: {
        handler: WallBeamConfigApp.#onSubmit,
        submitOnChange: false,
        closeOnSubmit: false
      },
      classes: ["foundry-beams", "fb-wall-beam-config-app"],
      window: {
        title: "foundry-beams.WallBeamConfig.Title",
        icon: "fas fa-grip-lines-vertical"
      },
      position: {
        width: 460,
        height: "auto"
      },
      actions: {
        saveWallBeamConfig: WallBeamConfigApp.#saveWallBeamConfig
      }
    };

    static PARTS = {
      body: {
        template: `modules/${MODULE_ID}/templates/apps/wall-beam-config.hbs`
      }
    };

    /**
     * Edit mirror and reaction settings for one WallDocument.
     */
    constructor({ wallDocument } = {}, options = {}) {
      super(options);
      this.wallDocument = wallDocument;
    }

    /**
     * Builds the template context consumed by the Handlebars view without persisting changes.
     */
    async _prepareContext(options) {
      return {
        ...(await super._prepareContext(options)),
        wallId: this.wallDocument?.id ?? "",
        canDeflect: isTransparentBeamWall(this.wallDocument),
        receiverFilter: prepareReceiverFilter(this.wallDocument.parent, readWallBeamConfig(this.wallDocument)),
        config: readWallBeamConfig(this.wallDocument)
      };
    }

    /**
     * Attaches DOM event listeners after ApplicationV2 rendering.
     */
    _onRender(context, options) {
      super._onRender(context, options);
      this.element.querySelector('[name="isReactive"]')?.addEventListener("change", () => syncReactiveFields(this.element));
      this.element.querySelector('[name="isReactiveExit"]')?.addEventListener("change", () => syncReactiveFields(this.element));
      this.element.querySelector('[name="isDeflector"]')?.addEventListener("change", () => syncOpticsFields(this.element, this.wallDocument));
      this.element.querySelector('[name="isMirror"]')?.addEventListener("change", () => syncOpticsFields(this.element, this.wallDocument));
      syncOpticsFields(this.element, this.wallDocument);
      syncReactiveFields(this.element);
    }

    /**
     * Save from the rendered controls so temporarily disabled reaction fields
     * retain their targets even though FormData omits disabled inputs.
     */
    static async #onSubmit(event, form, _formData) {
      event.preventDefault();
      await saveWallBeamConfig(this.wallDocument, readWallBeamConfigForm(form));
      ui.notifications?.info(game.i18n.localize("foundry-beams.WallBeamConfig.Saved"));
      this.render({ force: true });
    }

    /**
     * Save only the module-owned wall settings; Foundry broadcasts the Document update.
     */
    static async #saveWallBeamConfig(event, _target) {
      event.preventDefault();
      await saveWallBeamConfig(this.wallDocument, readWallBeamConfigForm(this.element));
      ui.notifications?.info(game.i18n.localize("foundry-beams.WallBeamConfig.Saved"));
      this.render({ force: true });
    }
}

/**
 * Reads wall beam behavior from wall flags and applies defaults for missing values.
 */
function readWallBeamConfig(wallDocument) {
  const stored = wallDocument?.getFlag?.(MODULE_ID, "mirror") ?? {};
  return foundry.utils.mergeObject(DEFAULT_WALL_BEAM_CONFIG, stored, { inplace: false });
}

/**
 * Reads wall behavior values from the rendered wall configuration form.
 */
function readWallBeamConfigForm(form) {
  return normalizeWallBeamConfig({
    ...readReceiverFilter(form),
    isDeflector: form.querySelector('[name="isDeflector"]')?.checked,
    deflectionAngle: form.querySelector('[name="deflectionAngle"]')?.value,
    isMirror: form.querySelector('[name="isMirror"]')?.checked,
    isReactive: form.querySelector('[name="isReactive"]')?.checked,
    macro: form.querySelector('[name="macro"]')?.value,
    isReactiveExit: form.querySelector('[name="isReactiveExit"]')?.checked,
    macroExit: form.querySelector('[name="macroExit"]')?.value
  });
}

/**
 * Normalizes wall behavior flags and macro UUID fields before saving.
 */
function normalizeWallBeamConfig(data = {}) {
  const angle = Number(data.deflectionAngle ?? 30);
  if (!Number.isFinite(angle) || Math.abs(angle) > 180) throw new Error("Deflection angle must be between -180 and 180 degrees.");
  if (data.isDeflector && data.isMirror) throw new Error("A wall cannot both reflect and transmit a beam.");
  return {
    ...normalizeReceiverFilter(data),
    isDeflector: Boolean(data.isDeflector), deflectionAngle: angle,
    isMirror: Boolean(data.isMirror),
    isReactive: Boolean(data.isReactive),
    macro: String(data.macro ?? "").trim(),
    isReactiveExit: Boolean(data.isReactiveExit),
    macroExit: String(data.macroExit ?? "").trim()
  };
}

/**
 * Writes normalized wall behavior configuration to the WallDocument flags.
 */
async function saveWallBeamConfig(wallDocument, config) {
  if (!wallDocument) return;
  if (!game.user.isGM) throw new Error("Only a GM can configure optical walls.");
  if (config.isDeflector && !isTransparentBeamWall(wallDocument)) {
    throw new Error("Deflection requires Sight and Light restrictions set to None. Save the native wall settings first.");
  }
  await wallDocument.setFlag(MODULE_ID, "mirror", config);
}

/**
 * Enables or disables macro UUID inputs based on the corresponding reactive wall toggles.
 */
function syncReactiveFields(root) {
  const enterEnabled = Boolean(root?.querySelector?.('[name="isReactive"]')?.checked);
  const exitEnabled = Boolean(root?.querySelector?.('[name="isReactiveExit"]')?.checked);

  const macro = root?.querySelector?.('[name="macro"]');
  const macroExit = root?.querySelector?.('[name="macroExit"]');

  if (macro) macro.disabled = !enterEnabled;
  if (macroExit) macroExit.disabled = !exitEnabled;
}

/** Mirror and transmission are alternatives; native opacity must be saved before enabling transmission. */
function syncOpticsFields(root, wall) {
  const deflector = root.querySelector('[name="isDeflector"]');
  const mirror = root.querySelector('[name="isMirror"]');
  deflector.disabled = (!isTransparentBeamWall(wall) && !deflector.checked) || mirror.checked;
  mirror.disabled = deflector.checked;
  root.querySelector('[name="deflectionAngle"]').disabled = !deflector.checked || deflector.disabled;
}
