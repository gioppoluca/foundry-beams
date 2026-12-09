import { prepareReceiverFilter, readReceiverFilter } from "../scene/BeamReceiverFilter.js";
import { TokenAttachedWall } from "../scene/TokenAttachedWall.js";
/**
 * Scene-backed beam editor for one token. This app edits outgoing definitions and Token receiver settings, both owned by the Scene.
 */
import { BeamService } from "../core/BeamService.js";
import { BeamStore } from "../scene/BeamStore.js";
import { BeamTokenReactionStore } from "../scene/BeamTokenReactionStore.js";
import { TokenBeamSource } from "../scene/TokenBeamSource.js";
import { BeamRegionManager } from "../scene/BeamRegionManager.js";
import { BeamStyleRegistry } from "../rendering/BeamStyleRegistry.js";
import { prepareBeamAutomation, readBeamAutomation, syncBeamAutomationFields } from "./token-automation.js";
import { openBeamColorsEditor } from "./BeamColorsEditorApp.js";
import { DEFAULT_BEAM_AUDIO, resolveBeamAudio } from "../audio/BeamAudioSettings.js";
import {
  DEFAULT_BEAM_MAX_BOUNCES,
  DEFAULT_BEAM_MAX_DISTANCE,
  DEFAULT_BEAM_STYLE,
  DEFAULT_BEAM_WIDTH,
  MODULE_ID
} from "../utils/constants.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const DEFAULT_BEAM_OFFSET = 0;
const DEFAULT_BEAM_COLOR = "#ff0000";

const DEFAULT_HUD = {
  playerControl: "everyone",
  controlHudMode: 0,
  hudDialColorImg: "",
  hudDialRotationImg: "",
  hudDialColorShadowImg: "",
  hudDialRotationShadowImg: "",
  colors: ["#ffffff"],
  hudUseActivatorButton: false,
  hudActivatorOffImg: "",
  hudActivatorOnImg: "",
  hudRotationSteps: 12,
  hudColorStep: 0,
  hudRotationStep: 0
};

export class TokenBeamConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "foundry-beams-token-beam-config",
    tag: "form",
    form: {
      handler: TokenBeamConfigApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: false
    },
    classes: ["foundry-beams", "fb-token-beam-config-app"],
    window: {
      title: "foundry-beams.TokenBeamConfig.Title",
      icon: "fas fa-lightbulb",
      resizable: true
    },
    position: {
      width: 620,
      height: 700
    },
    actions: {
      addBeam: TokenBeamConfigApp.#addBeam,
      deleteBeam: TokenBeamConfigApp.#deleteBeam,
      configureRegion: TokenBeamConfigApp.#configureRegion,
      editHudColors: TokenBeamConfigApp.#editHudColors
    }
  };

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/apps/token-beam-config.hbs`,
      // Foundry restores this area's scroll position when the part is rebuilt.
      // Its actual height and overflow are supplied by the scoped stylesheet.
      scrollable: [".fb-token-beam-config__list"]
    }
  };

  // The available tabs come from Scene definitions, not a fixed material list.
  static TABS = { beams: { tabs: [] } };
  tabGroups = { beams: null };

  /**
   * Bind this editor to one emitter and its owning Scene; persistent definitions stay outside the Token flags.
   */
  constructor({ tokenDocument, scene } = {}, options = {}) {
    super({ ...options });
    this.tokenDocument = tokenDocument;
    this.scene = scene ?? tokenDocument?.parent ?? canvas?.scene;
  }

  /**
   * Read and order the emitter's definitions, then build editable rows and style selectors.
   */
  async _prepareContext(options) {
    const definitions = this.#getBeams();
    // Keep selection by stable ID through re-renders; a removed tab falls back
    // to the first surviving beam. No selection state is persisted on the Scene.
    if (!["receiver", "automation", "wall"].includes(this.tabGroups.beams) && !definitions.some(beam => beam.id === this.tabGroups.beams)) {
      this.tabGroups.beams = definitions[0]?.id ?? "receiver";
    }
    const beams = definitions.map((beam, index) => this.#toViewModel(beam, index));

    return {
      ...(await super._prepareContext(options)),
      tokenName: this.tokenDocument?.name ?? "",
      beams,
      receiver: { ...BeamTokenReactionStore.get(this.scene, this.tokenDocument.uuid), selected: this.tabGroups.beams === "receiver",
        tabButtonId: `fb-receiver-tab-${this.tokenDocument.id}`, tabPanelId: `fb-receiver-panel-${this.tokenDocument.id}` },
      automation: { ...prepareBeamAutomation(this.tokenDocument, definitions), selected: this.tabGroups.beams === "automation",
        tabButtonId: `fb-automation-tab-${this.tokenDocument.id}`, tabPanelId: `fb-automation-panel-${this.tokenDocument.id}` },
      receiverFilter: prepareReceiverFilter(this.scene, BeamTokenReactionStore.get(this.scene, this.tokenDocument.uuid)),
      wall: { ...TokenAttachedWall.get(this.tokenDocument), selected: this.tabGroups.beams === "wall",
        types: ["solid", "mirror", "lens"].map(value => ({ value, selected: value === TokenAttachedWall.get(this.tokenDocument).type })) },
      styleOptions: getStyleOptions()
    };
  }

  /** Supply the native V14 tab configuration from the emitter's current definitions. */
  _getTabsConfig(group) {
    if (group !== "beams") return super._getTabsConfig(group);
    const tabs = this.#getBeams().map((beam, index) => ({
      id: beam.id, label: beam.metadata?.label ?? `Beam ${index + 1}`
    }));
    tabs.push({ id: "receiver", label: "foundry-beams.TokenReceiver.Tab" });
    tabs.push({ id: "automation", label: "foundry-beams.Automation.Tab" });
    tabs.push({ id: "wall", label: "Attached Wall" });
    return { tabs, initial: tabs[0]?.id };
  }

  /** Read one ordered list for both the form and native tab descriptors. */
  #getBeams() {
    return BeamStore.getForToken(this.scene, this.tokenDocument?.uuid)
      .sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0));
  }

  /** Let Foundry change panels in place, then update focus metadata without saving the form. */
  changeTab(tab, group, options = {}) {
    const previous = this.tabGroups[group];
    super.changeTab(tab, group, { updatePosition: false, ...options });
    if (group !== "beams" || previous === this.tabGroups.beams) return;
    this.#syncBeamTabs();
    const scroller = this.element.querySelector(".fb-token-beam-config__list");
    if (scroller) scroller.scrollTop = 0;
  }

  /** Keep one keyboard tab stop and correct selected state on the native beam navigation. */
  #syncBeamTabs() {
    const nav = this.element.querySelector("[data-beam-tabs]");
    if (!nav) return;
    for (const button of nav.querySelectorAll('[data-action="tab"]')) {
      const selected = button.dataset.tab === this.tabGroups.beams;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected) button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  /** Follow the usual horizontal tab keys while native changeTab remains the only panel switcher. */
  #onTabKeydown(event) {
    const button = event.target.closest('[data-action="tab"]');
    if (!button) return;
    const buttons = Array.from(button.parentElement.querySelectorAll('[data-action="tab"]'));
    const index = buttons.indexOf(button);
    let next;
    if (event.key === "ArrowRight") next = (index + 1) % buttons.length;
    else if (event.key === "ArrowLeft") next = (index + buttons.length - 1) % buttons.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else return;
    event.preventDefault();
    this.changeTab(buttons[next].dataset.tab, "beams");
    buttons[next].focus();
  }

  /** Reveal the first invalid panel before browser validation tries to focus its control. */
  #onInvalidField() {
    const invalid = this.element.querySelector(".fb-token-beam-config__list :invalid");
    const row = invalid?.closest('[data-group="beams"][data-tab]');
    if (row) this.changeTab(row.dataset.tab, "beams");
  }

  /** Keep backend and optional material controls aligned with each row's selected style. */
  _onRender(context, options) {
    super._onRender(context, options);
    const nav = this.element.querySelector("[data-beam-tabs]");
    if (nav && !nav.dataset.beamTabsBound) {
      nav.addEventListener("keydown", event => this.#onTabKeydown(event));
      // Invalid events do not bubble. Capture them on this replaceable part,
      // including hidden panels, while leaving native validation in control.
      this.element.querySelector(".fb-token-beam-config__list")
        .addEventListener("invalid", () => this.#onInvalidField(), true);
      nav.dataset.beamTabsBound = "true";
    }
    this.#syncBeamTabs();
    const receiver = this.element.querySelector("[data-beam-receiver]");
    for (const input of receiver?.querySelectorAll('input[type="checkbox"]') ?? []) {
      if (input.dataset.receiverBound) continue;
      input.addEventListener("change", () => syncReceiverFields(receiver));
      input.dataset.receiverBound = "true";
    }
    syncReceiverFields(receiver);
    const automation = this.element.querySelector("[data-beam-automation]");
    if (automation && !automation.dataset.automationBound) {
      automation.addEventListener("change", () => syncBeamAutomationFields(automation));
      automation.dataset.automationBound = "true";
    }
    syncBeamAutomationFields(automation);
    for (const row of this.element.querySelectorAll("[data-beam-id]")) {
      const selector = row.querySelector('[name="beamStyle"]');
      if (selector && !selector.dataset.beamStyleBound) {
        selector.addEventListener("change", () => syncStyleControls(row));
        selector.dataset.beamStyleBound = "true";
      }
      const detail = row.querySelector('[name="useDetailColor"]');
      if (detail && !detail.dataset.detailColorBound) {
        detail.addEventListener("change", () => syncStyleControls(row));
        detail.dataset.detailColorBound = "true";
      }
      syncStyleControls(row);
    }
  }

  /**
   * Save every tab, including inactive panels, then refresh committed runtimes and close.
   */
  static async #onSubmit(event, form, _formData) {
    event.preventDefault();

    await this.#saveFromForm(form);
    await BeamService.refreshScene(this.scene, { force: true });

    ui.notifications?.info(game.i18n.localize("foundry-beams.TokenBeamConfig.Saved"));
    return this.close();
  }

  /**
   * Save pending row edits, allocate a new emitter ordinal and create a beam with editor defaults.
   */
  static async #addBeam(_event, _target) {
    await this.#saveFromForm(this.element);

    const existing = BeamStore.getForToken(this.scene, this.tokenDocument.uuid);
    const ordinal = BeamStore.nextOrdinalForToken(this.scene, this.tokenDocument.uuid);
    const next = this.#buildBeamData({ ordinal, index: existing.length });

    const created = await BeamService.createBeamForTokenDocument(this.tokenDocument, next, { scene: this.scene, refresh: true });
    this.tabGroups.beams = created.id;
    this.render({ force: true });
  }

  /**
   * Preserve pending edits before deleting the selected definition and rebuilding the tabs.
   */
  static async #deleteBeam(event, target) {
    event.preventDefault();
    const beamId = target.closest("[data-beam-id]")?.dataset?.beamId;
    if (!beamId) return;

    await this.#saveFromForm(this.element);
    await BeamService.deleteBeam(beamId, { scene: this.scene, refresh: true });
    this.render({ force: true });
  }

  /**
   * Save row edits and open the native Region behavior editor for the selected beam.
   */
  static async #configureRegion(event, target) {
    event.preventDefault();
    await this.#saveFromForm(this.element);

    const beamId = target.closest("[data-beam-id]")?.dataset?.beamId;
    const beam = BeamStore.get(this.scene, beamId);
    if (!beam) return;

    const tokenSource = TokenBeamSource.fromTokenDocument(this.tokenDocument);
    await BeamRegionManager.openConfig({ scene: this.scene, beam, tokenSource });
  }

  /**
   * Save row edits before opening the selected beam's separate palette editor.
   */
  static async #editHudColors(event, target) {
    event.preventDefault();
    await this.#saveFromForm(this.element);

    const beamId = target.closest("[data-beam-id]")?.dataset?.beamId;
    if (!beamId) return;

    openBeamColorsEditor({
      scene: this.scene,
      beamId,
      onSave: () => this.render({ force: true })
    });
  }

  /**
   * Read every rendered row, including inactive tabs, and refresh once after the definition writes.
   */
  async #saveFromForm(form) {
    if (!this.tokenDocument || !this.scene || !form) return;

    // Validate receiver inputs before saving any outgoing beam. Disabled
    // target inputs are read directly so their saved text is not discarded.
    const receiver = form.querySelector("[data-beam-receiver]");
    const reaction = receiver ? BeamTokenReactionStore.normalize({
      ...readReceiverFilter(receiver),
      isReactive: Boolean(receiver.querySelector('[name="receiverEnter"]')?.checked),
      macro: receiver.querySelector('[name="receiverEnterTarget"]')?.value ?? "",
      isReactiveExit: Boolean(receiver.querySelector('[name="receiverExit"]')?.checked),
      macroExit: receiver.querySelector('[name="receiverExitTarget"]')?.value ?? ""
    }) : null;

    const wallPanel = form.querySelector("[data-attached-wall]");
    const wallConfig = wallPanel ? TokenAttachedWall.normalize({
      enabled: wallPanel.querySelector('[name="wallEnabled"]').checked,
      type: wallPanel.querySelector('[name="wallType"]').value,
      angle: wallPanel.querySelector('[name="wallAngle"]').value,
      rotationOffset: wallPanel.querySelector('[name="wallRotationOffset"]').value
    }) : null;
    const automation = readBeamAutomation(form.querySelector("[data-beam-automation]"), this.#getBeams());
    if (automation && !game.user.isGM) throw new Error("Only a GM can configure beam automations.");
    const rows = Array.from(form.querySelectorAll("[data-beam-id]"));
    for (const row of rows) {
      const beamId = row.dataset.beamId;
      const existing = BeamStore.get(this.scene, beamId);
      if (!existing || existing.originTokenUuid !== this.tokenDocument.uuid) {
        throw new Error("Unknown beam for this emitter: " + beamId);
      }
      const patch = this.#readBeamRow(row, existing);
      await BeamService.updateBeam(beamId, patch, {
        scene: this.scene, refresh: false, replaceStyleConfig: true
      });
    }

    if (wallConfig) await TokenAttachedWall.configure(this.tokenDocument, wallConfig);
    if (reaction) await BeamService.configureTokenBeamReaction(this.tokenDocument, reaction, { scene: this.scene, refresh: false });
    if (automation) await this.tokenDocument.setFlag(MODULE_ID, "turnAutomation", automation);

    await BeamService.refreshScene(this.scene, { force: true });
  }

  /**
   * Save the selected material's current controls as a complete override object.
   * Layer arrays, atlas paths and shader defaults belong to the material class;
   * copying the previous config would freeze them or carry them into another style.
   */
  #readBeamRow(row, existing = {}) {
    // A control named "style" shadows HTMLFormElement.style and breaks native
    // window positioning. This is only a form name; the stored key stays style.
    const styleType = row.querySelector('[name="beamStyle"]')?.value ?? DEFAULT_BEAM_STYLE;
    const colorHex = normalizeHexColor(row.querySelector('[name="colorHex"]')?.value, DEFAULT_BEAM_COLOR);
    const width = readNumber(row, "width", DEFAULT_BEAM_WIDTH);
    const hud = readHudRow(row, existing?.hud);
    const particleBackend = (game.settings.get(MODULE_ID, "developmentMode")
      ? row.querySelector('[name="particleBackend"]')?.value : undefined)
      ?? existing?.style?.config?.particleBackend ?? "";
    const materialConfig = {};
    // Read only controls declared by the selected material. Hidden groups do
    // not contribute overrides to this save, even when their path names match.
    const style = BeamStyleRegistry.get(styleType);
    for (const control of style.editorToggles ?? []) {
      const input = row.querySelector(`[data-style-controls="${styleType}"] [data-style-toggle="${control.path}"]`);
      if (input) writeMaterialValue(materialConfig, control.path, Boolean(input.checked));
    }
    for (const control of style.editorNumbers ?? []) {
      const input = row.querySelector(`[data-style-controls="${styleType}"] [data-style-number="${control.path}"]`);
      if (!input) continue;
      const value = Number(input.value);
      if (input.value.trim() === "" || !Number.isFinite(value) || value < control.min || value > control.max) {
        throw new Error("Invalid material number: " + control.path);
      }
      writeMaterialValue(materialConfig, control.path, value);
    }
    for (const control of style.editorColors ?? []) {
      const input = row.querySelector(`[data-style-controls="${styleType}"] [data-style-color="${control.path}"]`);
      if (!input) continue;
      const value = normalizeHexColor(input.value, null);
      if (!value) throw new Error("Invalid material color: " + control.path);
      writeMaterialValue(materialConfig, control.path, value);
    }
    if (style.supportsDetailColor) {
      const separate = row.querySelector('[name="useDetailColor"]')?.checked;
      materialConfig.detailColorHex = separate
        ? normalizeHexColor(row.querySelector('[name="detailColorHex"]')?.value, colorHex) : null;
    }

    return {
      enabled: Boolean(row.querySelector('[name="enabled"]')?.checked),
      active: row.querySelector('[name="active"]')?.checked ?? existing?.active !== false,
      angleOffset: readNumber(row, "angleOffset", 0),
      maxDistance: readNumber(row, "maxDistance", DEFAULT_BEAM_MAX_DISTANCE),
      maxBounces: readNumber(row, "maxBounces", DEFAULT_BEAM_MAX_BOUNCES),
      beamOffset: readNumber(row, "beamOffset", DEFAULT_BEAM_OFFSET),
      beamWidth: width,
      hasRegion: Boolean(row.querySelector('[name="hasRegion"]')?.checked),
      ...readAudioRow(row, existing.audio),
      style: {
        type: styleType,
        config: {
          ...materialConfig,
          particleBackend: particleBackend || null,
          colorHex
        }
      },
      hud,
      metadata: {
        ...(existing?.metadata ?? {}),
        colorHex,
        width
      }
    };
  }

  /**
   * Create the editor's initial geometry, laser appearance, HUD and display label for a new beam.
   */
  #buildBeamData({ ordinal, index }) {
    const colorHex = DEFAULT_BEAM_COLOR;

    return {
      ordinal,
      enabled: true,
      active: true,
      angleOffset: 0,
      maxDistance: DEFAULT_BEAM_MAX_DISTANCE,
      maxBounces: DEFAULT_BEAM_MAX_BOUNCES,
      beamOffset: DEFAULT_BEAM_OFFSET,
      beamWidth: DEFAULT_BEAM_WIDTH,
      hasRegion: false,
      audio: { ...DEFAULT_BEAM_AUDIO },
      style: {
        type: DEFAULT_BEAM_STYLE,
        config: {
          colorHex
        }
      },
      hud: foundry.utils.deepClone(DEFAULT_HUD),
      metadata: {
        label: `Beam ${index + 1}`,
        colorHex,
        width: DEFAULT_BEAM_WIDTH
      }
    };
  }

  /**
   * Prepare one definition for Handlebars, including selected style, backend and HUD options.
   */
  #toViewModel(beam, index) {
    const colorHex = normalizeHexColor(
      beam.style?.config?.colorHex ?? beam.metadata?.colorHex ?? numberToHex(beam.style?.config?.baseLine?.color),
      DEFAULT_BEAM_COLOR
    );
    const width = Number(beam.beamWidth ?? DEFAULT_BEAM_WIDTH);
    const hud = normalizeHud(beam.hud);
    const audio = resolveBeamAudio(beam.audio);

    return {
      id: beam.id,
      label: beam.metadata?.label ?? `Beam ${index + 1}`,
      selected: beam.id === this.tabGroups.beams,
      tabButtonId: `${this.id}-beam-tab-${index}`,
      tabPanelId: `${this.id}-beam-panel-${index}`,
      enabled: beam.enabled !== false,
      active: beam.active !== false,
      ordinal: Number(beam.ordinal ?? index),
      styleType: beam.style?.type ?? DEFAULT_BEAM_STYLE,
      developmentMode: Boolean(game.settings.get(MODULE_ID, "developmentMode")),
      usesParticleBackend: BeamStyleRegistry.get(beam.style?.type ?? DEFAULT_BEAM_STYLE).family === "particle",
      supportsDetailColor: Boolean(BeamStyleRegistry.get(beam.style?.type ?? DEFAULT_BEAM_STYLE).supportsDetailColor),
      useDetailColor: Boolean(normalizeHexColor(beam.style?.config?.detailColorHex, null)),
      detailColorHex: normalizeHexColor(beam.style?.config?.detailColorHex, colorHex),
      styleControlSets: getStyleControlSets(beam),
      particleBackendOptions: [
        { value: "", label: game.i18n.localize("foundry-beams.ParticleBackend.WorldDefault") },
        { value: "particle-generator", label: "ParticleGenerator" },
        { value: "pixi", label: "PIXI custom" }
      ].map(option => ({ ...option, selected: option.value === (beam.style?.config?.particleBackend ?? "") })),
      colorHex,
      width,
      beamOffset: Number(beam.beamOffset ?? DEFAULT_BEAM_OFFSET),
      maxDistance: Number(beam.maxDistance ?? DEFAULT_BEAM_MAX_DISTANCE),
      maxBounces: Number(beam.maxBounces ?? DEFAULT_BEAM_MAX_BOUNCES),
      angleOffset: Number(beam.angleOffset ?? 0),
      hasRegion: Boolean(beam.hasRegion),
      audioEnabled: audio.enabled,
      audioPath: audio.path,
      audioVolume: audio.volume,
      audioWidthMultiplier: audio.widthMultiplier,
      playerControlOptions: [
        { value: "owners", label: "Token owners" },
        { value: "everyone", label: "All players (puzzle control)" },
        { value: "none", label: "GM only" }
      ].map(option => ({ ...option, selected: option.value === hud.playerControl })),
      controlHudMode: Number(hud.controlHudMode ?? 0),
      hudDialColorImg: hud.hudDialColorImg ?? "",
      hudDialRotationImg: hud.hudDialRotationImg ?? "",
      hudDialColorShadowImg: hud.hudDialColorShadowImg ?? "",
      hudDialRotationShadowImg: hud.hudDialRotationShadowImg ?? "",
      hudUseActivatorButton: Boolean(hud.hudUseActivatorButton),
      hudActivatorOffImg: hud.hudActivatorOffImg ?? "",
      hudActivatorOnImg: hud.hudActivatorOnImg ?? "",
      hudRotationSteps: Number(hud.hudRotationSteps ?? 12),
      hudColorCount: Array.isArray(hud.colors) ? hud.colors.length : 0,
      hudModeOptions: [
        { value: 0, label: game.i18n.localize("foundry-beams.Settings.ControlHudModeNone"), selected: Number(hud.controlHudMode ?? 0) === 0 },
        { value: 1, label: game.i18n.localize("foundry-beams.Settings.ControlHudModeColor"), selected: Number(hud.controlHudMode ?? 0) === 1 },
        { value: 2, label: game.i18n.localize("foundry-beams.Settings.ControlHudModeRotation"), selected: Number(hud.controlHudMode ?? 0) === 2 },
        { value: 3, label: game.i18n.localize("foundry-beams.Settings.ControlHudModeBoth"), selected: Number(hud.controlHudMode ?? 0) === 3 }
      ],
      receiverFilter: prepareReceiverFilter(this.scene, BeamTokenReactionStore.get(this.scene, this.tokenDocument.uuid)),
      wall: { ...TokenAttachedWall.get(this.tokenDocument), selected: this.tabGroups.beams === "wall",
        types: ["solid", "mirror", "lens"].map(value => ({ value, selected: value === TokenAttachedWall.get(this.tokenDocument).type })) },
      styleOptions: getStyleOptions().map(option => ({
        ...option,
        selected: option.type === (beam.style?.type ?? DEFAULT_BEAM_STYLE)
      }))
    };
  }

}

/** Disabled reactions retain their target text, while native validation checks enabled targets only. */
function syncReceiverFields(root) {
  if (!root) return;
  for (const phase of ["Enter", "Exit"]) {
    const enabled = Boolean(root.querySelector(`[name="receiver${phase}"]`)?.checked);
    const input = root.querySelector(`[name="receiver${phase}Target"]`);
    if (input) { input.disabled = !enabled; input.required = enabled; }
  }
}

/**
 * List registered style IDs and display labels for configuration selectors.
 */
function getStyleOptions() {
  return BeamStyleRegistry.list().map(style => ({
    type: style.id,
    label: style.label ?? style.id,
    family: style.family
  }));
}

/** Read the optional audio panel without replacing settings when an older/external form omits it. */
function readAudioRow(row, existing) {
  const enabled = row.querySelector('[name="beamAudioEnabled"]');
  if (!enabled) return existing === undefined ? {} : { audio: foundry.utils.deepClone(existing) };
  const audio = { ...DEFAULT_BEAM_AUDIO, ...existing };
  return { audio: {
    enabled: Boolean(enabled.checked),
    path: readString(row, "beamAudioPath", audio.path),
    volume: readNumber(row, "beamAudioVolume", audio.volume),
    widthMultiplier: readNumber(row, "beamAudioWidthMultiplier", audio.widthMultiplier)
  } };
}

/** Build only the boolean, numeric and color controls explicitly declared by each material. */
function getStyleControlSets(beam) {
  return BeamStyleRegistry.list().flatMap(entry => {
    const style = BeamStyleRegistry.get(entry.id), controls = style.editorToggles ?? [], numbers = style.editorNumbers ?? [], colors = style.editorColors ?? [];
    if (!controls.length && !numbers.length && !colors.length) return [];
    // Only the current material owns the saved choices. Other groups start
    // from their own defaults even when they expose similarly named toggles.
    const config = style.normalizeConfig(entry.id === beam.style?.type ? beam.style?.config ?? {} : {});
    return [{ type: entry.id, selected: entry.id === beam.style?.type, label: style.editorLabel ?? style.label,
      controls: controls.map(control => ({ ...control,
        checked: foundry.utils.getProperty(config, control.path) !== false })),
      colors: colors.map(control => ({ ...control, value: normalizeHexColor(foundry.utils.getProperty(config, control.path), "#ffffff") })),
      numbers: numbers.map(control => ({ ...control,
        value: foundry.utils.getProperty(config, control.path) })) }];
  });
}

/** Refresh visibility on style changes without submitting or losing unsaved row values. */
function syncStyleControls(row) {
  const selector = row.querySelector('[name="beamStyle"]');
  if (!selector) return;
  const style = BeamStyleRegistry.get(selector.value);
  const particle = style.family === "particle";
  const backend = row.querySelector("[data-particle-backend]");
  if (backend) backend.hidden = !particle;
  const input = row.querySelector('[name="particleBackend"]');
  if (input) input.disabled = !particle;
  const detailGroup = row.querySelector("[data-detail-color]");
  if (detailGroup) detailGroup.hidden = !style.supportsDetailColor;
  const separate = row.querySelector('[name="useDetailColor"]');
  if (separate) separate.disabled = !style.supportsDetailColor;
  const detailColor = row.querySelector('[name="detailColorHex"]');
  if (detailColor) detailColor.disabled = !style.supportsDetailColor || !separate?.checked;
  for (const group of row.querySelectorAll("[data-style-controls]")) {
    group.hidden = group.dataset.styleControls !== selector.value;
    for (const toggle of group.querySelectorAll("[data-style-toggle]")) toggle.disabled = group.hidden;
    for (const number of group.querySelectorAll("[data-style-number]")) number.disabled = group.hidden;
    for (const color of group.querySelectorAll("[data-style-color]")) color.disabled = group.hidden;
  }
}

/** Set a material-declared primitive path on a detached config, rejecting prototype keys. */
function writeMaterialValue(config, path, value) {
  const parts = path.split(".");
  if (!parts.length || parts.some(key => !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key)
    || ["__proto__", "prototype", "constructor"].includes(key))) throw new Error("Invalid material control path.");
  let target = config;
  for (const key of parts.slice(0, -1)) {
    if (!target[key] || typeof target[key] !== "object" || Array.isArray(target[key])) target[key] = {};
    target = target[key];
  }
  target[parts.at(-1)] = value;
}

/**
 * Merge rendered HUD controls into sanitized existing settings without discarding the palette.
 */
function readHudRow(row, existingHud = {}) {
  const hud = normalizeHud(existingHud);
  const colors = hud.colors.length ? hud.colors : [...DEFAULT_HUD.colors];
  const rotationSteps = clampInt(readNumber(row, "hudRotationSteps", hud.hudRotationSteps), 1, 360, DEFAULT_HUD.hudRotationSteps);

  return {
    ...hud,
    playerControl: readString(row, "playerControl", hud.playerControl),
    controlHudMode: clampInt(readNumber(row, "controlHudMode", hud.controlHudMode), 0, 3, DEFAULT_HUD.controlHudMode),
    hudDialColorImg: readString(row, "hudDialColorImg", hud.hudDialColorImg),
    hudDialRotationImg: readString(row, "hudDialRotationImg", hud.hudDialRotationImg),
    hudDialColorShadowImg: readString(row, "hudDialColorShadowImg", hud.hudDialColorShadowImg),
    hudDialRotationShadowImg: readString(row, "hudDialRotationShadowImg", hud.hudDialRotationShadowImg),
    hudUseActivatorButton: Boolean(row.querySelector('[name="hudUseActivatorButton"]')?.checked),
    hudActivatorOffImg: readString(row, "hudActivatorOffImg", hud.hudActivatorOffImg),
    hudActivatorOnImg: readString(row, "hudActivatorOnImg", hud.hudActivatorOnImg),
    hudRotationSteps: rotationSteps,
    hudColorStep: clampInt(hud.hudColorStep, 0, colors.length - 1, 0),
    hudRotationStep: clampInt(hud.hudRotationStep, 0, rotationSteps - 1, 0),
    colors
  };
}

/**
 * Provide editable HUD defaults and clamp palette and rotation indices to their valid ranges.
 */
function normalizeHud(hud = {}) {
  const source = hud ?? {};
  const colors = Array.isArray(source.colors) && source.colors.length
    ? source.colors.map(color => normalizeHexColor(color, null)).filter(Boolean)
    : [...DEFAULT_HUD.colors];

  const rotationSteps = clampInt(source.hudRotationSteps, 1, 360, DEFAULT_HUD.hudRotationSteps);

  return {
    ...DEFAULT_HUD,
    ...foundry.utils.deepClone(source),
    colors: colors.length ? colors : [...DEFAULT_HUD.colors],
    hudRotationSteps: rotationSteps,
    hudColorStep: clampInt(source.hudColorStep, 0, Math.max(0, colors.length - 1), DEFAULT_HUD.hudColorStep),
    hudRotationStep: clampInt(source.hudRotationStep, 0, rotationSteps - 1, DEFAULT_HUD.hudRotationStep)
  };
}

/**
 * Read a finite numeric form value or return the field's fallback.
 */
function readNumber(row, name, fallback) {
  const value = Number(row.querySelector(`[name="${name}"]`)?.value);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Read and trim a string control, retaining the fallback when the control is absent.
 */
function readString(row, name, fallback = "") {
  const value = row.querySelector(`[name="${name}"]`)?.value;
  return typeof value === "string" ? value.trim() : fallback;
}

/**
 * Normalize a numeric editor value to an integer within the configured limits.
 */
function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.floor(n);
  return Math.max(min, Math.min(max, i));
}

/**
 * Validate a CSS six-digit RGB color without accepting malformed form input.
 */
function normalizeHexColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed;
  return fallback;
}

/**
 * Convert a finite numeric tint into a padded CSS RGB color for a color input.
 */
function numberToHex(value) {
  if (!Number.isFinite(value)) return null;
  return `#${Number(value).toString(16).padStart(6, "0").slice(-6)}`;
}
