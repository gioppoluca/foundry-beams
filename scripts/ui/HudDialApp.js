/**
 * Per-beam player controls. Buttons send semantic commands, never a stale copy of
 * Scene configuration. Document updates remain the UI's source of truth, so a
 * delayed RPC response cannot overwrite a newer change from another client.
 */
import { BeamService } from "../core/BeamService.js";
import { BeamStore } from "../scene/BeamStore.js";
import { BeamPermissions } from "../core/BeamPermissions.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const openApps = new Set();

/** Open or focus the emitter's dial window instead of registering duplicate windows for one Token. */
export function openHudDialAppForToken(token) {
  if (!token?.document) return;
  const existing = [...openApps].find(app => app.tokenDocument.uuid === token.document.uuid);
  if (existing) { existing.render({ force: true }); existing.bringToFront?.(); return existing; }
  const app = new HudDialApp({ token });
  app.render({ force: true });
  return app;
}

/** Refresh open windows after native Document synchronization; no per-window global hooks are registered. */
export function refreshOpenBeamHuds(scene, tokenId = null) {
  for (const app of openApps) {
    if (app.scene.id !== scene?.id || (tokenId && app.tokenDocument.id !== tokenId)) continue;
    if (app.rendered) app.render({ force: true });
  }
}

/** Release all Scene-bound dial windows when the canvas is torn down. */
export function closeBeamHuds() {
  for (const app of [...openApps]) app.close().catch(error => logger.warn("Beam HUD close failed", error));
}

class HudDialApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "foundry-beams-hud-dial-app", classes: ["foundry-beams", "fb-hud-dial-app"],
    window: { title: "Rune Dial", resizable: true }, position: { width: 800, height: 600 },
    actions: { rotatecolor: HudDialApp.rotateColor, rotaterotation: HudDialApp.rotateRotation,
      togglehudactive: HudDialApp.toggleHudActive, togglebeam: HudDialApp.toggleBeam }
  };
  static PARTS = { main: { id: "main", template: `modules/${MODULE_ID}/templates/hud/rune-dial.hbs` } };

  /** Keep local cosmetic activators and in-flight state, while definitions remain on the Scene. */
  constructor({ token } = {}) {
    super({ id: `foundry-beams-hud-${token.document.id}` });
    this.token = token;
    this.tokenDocument = token.document;
    this.scene = token.document.parent;
    this._hudState = new Map();
    this._closed = false;
    this.#refreshStateFromScene();
    openApps.add(this);
  }

  /** Remove the window from centralized refresh ownership before closing its DOM. */
  async close(options = {}) {
    this._closed = true;
    openApps.delete(this);
    return super.close(options);
  }

  /** Re-read current definitions without replacing pending state or local cosmetic activators. */
  async _prepareContext(options) {
    this.#refreshStateFromScene();
    return { ...(await super._prepareContext(options)), beams: [...this._hudState.entries()].map(([id, state]) => ({
      id, label: state.label, enabled: state.beam.enabled !== false && state.beam.active !== false, pending: state.pending,
      beamToggleLabel: state.beam.enabled !== false && state.beam.active !== false ? "Switch beam off" : "Switch beam on",
      controlHudMode: state.mode, radials: buildHudDialModel(state),
      showActivator: state.useHudActivatorButton, hudActive: state.hudActive,
      // A single configured image is valid for both states; two images can show
      // distinct states. Keep the fallback element in the DOM for live updates.
      hudActivatorImg: activatorImage(state)
    })) };
  }

  /** Bind the newly rendered controls to each beam's local view state. */
  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element?.root ?? this.element;
    if (!root) return;
    for (const [id, state] of this._hudState) {
      const row = root.querySelector(`[data-beam-id="${CSS.escape(id)}"]`);
      for (const [property, selector] of Object.entries({
        runeColorEl: '[data-role="runecolor"]', countColorEl: '[data-role="countcolor"]',
        runeRotateEl: '[data-role="runerotation"]', countRotateEl: '[data-role="countrotation"]',
        dialGridEl: ".hud-dial-grid", activatorImgEl: '[data-role="hud-activator-img"]',
        activatorEl: '[data-action="togglehudactive"]', activatorFallbackEl: ".fb-hud-activator-fallback",
        toggleEl: '[data-action="togglebeam"]', rowEl: null
      })) state[property] = selector ? row?.querySelector(selector) : row;
    }
    this.#updateUI();
  }

  /** Ask the writer to advance its current palette index by one. */
  static async rotateColor(_event, target) {
    await this.#run(target, "nextColor");
  }

  /** Ask the writer to advance its current angle by one configured step. */
  static async rotateRotation(_event, target) {
    await this.#run(target, "stepRotation");
  }

  /** Switch the definition on/off; disabled beams remain in this window so players can switch them back on. */
  static async toggleBeam(_event, target) {
    await this.#run(target, "power");
  }

  /** Toggle only the cosmetic dial activator, which grants no permission and changes no world data. */
  static toggleHudActive(_event, target) {
    const state = this._hudState.get(target.closest("[data-beam-id]")?.dataset?.beamId);
    if (!state?.useHudActivatorButton) return;
    state.hudActive = !state.hudActive;
    this.#updateUI();
  }

  /** Block duplicate clicks until acknowledgement, report failures, then render native Scene state. */
  async #run(target, operation) {
    const id = target.closest("[data-beam-id]")?.dataset?.beamId;
    const state = this._hudState.get(id);
    if (!state || state.pending || (operation !== "power" && !this.#canUseDials(state))) return;
    state.pending = true;
    this.#updateUI();
    try { await BeamService.controlBeam(id, operation, {}, { scene: this.scene }); }
    catch (error) {
      logger.warn("Beam HUD command failed", { id, operation, error: error.message });
      ui.notifications?.error(error.message);
    } finally {
      const current = this._hudState.get(id);
      if (current) current.pending = false;
      if (!this._closed) { this.#refreshStateFromScene(); this.#updateUI(); }
    }
  }

  /** Keep permitted configured beams, including switched-off ones, in ordinal order. */
  #refreshStateFromScene() {
    if (this.scene.tokens.get(this.tokenDocument.id) !== this.tokenDocument) { this._hudState.clear(); return; }
    const next = new Map();
    const beams = BeamStore.getForToken(this.scene, this.tokenDocument.uuid)
      .filter(beam => BeamPermissions.hasHud(beam, this.tokenDocument))
      .sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0));
    for (const [index, beam] of beams.entries()) next.set(beam.id, this.#buildState(beam, index, this._hudState.get(beam.id)));
    this._hudState = next;
  }

  /** Derive angles from committed definitions while retaining DOM references through acknowledgement updates. */
  #buildState(beam, index, previous) {
    const hud = beam.hud ?? {}, colors = hud.colors?.length ? hud.colors : ["#ffffff"];
    const stepsColor = colors.length, stepColor = clampInt(hud.hudColorStep, 0, stepsColor - 1, 0);
    const stepsRotation = clampInt(hud.hudRotationSteps, 1, 360, 12);
    const stepRotation = clampInt(hud.hudRotationStep, 0, stepsRotation - 1, 0);
    const initialRotation = Number(this.tokenDocument.rotation ?? 0), angleOffset = Number(beam.angleOffset ?? 0);
    return {
      ...Object.fromEntries(["runeColorEl", "countColorEl", "runeRotateEl", "countRotateEl", "dialGridEl", "activatorImgEl", "activatorEl", "activatorFallbackEl", "toggleEl", "rowEl"]
        .map(key => [key, previous?.[key]])),
      beam, label: beam.metadata?.label ?? `Beam ${index + 1}`, mode: Number(hud.controlHudMode ?? 0), colors,
      pending: previous?.pending ?? false,
      useHudActivatorButton: Boolean(hud.hudUseActivatorButton), hudActive: previous?.hudActive ?? !hud.hudUseActivatorButton,
      hudActivatorOffImg: hud.hudActivatorOffImg || null, hudActivatorOnImg: hud.hudActivatorOnImg || null,
      stepsColor, stepColor, stepsRotation, stepRotation, initialRotation,
      angleColorStep: 360 / stepsColor, angleRotationStep: 360 / stepsRotation,
      angleColor: stepColor / stepsColor * 360, angleOffset,
      baseAngleOffset: angleOffset - stepRotation * 360 / stepsRotation,
      angleRotation: normalizeAngle(initialRotation + angleOffset),
      hudDialColorShadowImg: hud.hudDialColorShadowImg || null, hudDialRotationShadowImg: hud.hudDialRotationShadowImg || null,
      hudDialColorImg: hud.hudDialColorImg || null, hudDialRotationImg: hud.hudDialRotationImg || null
    };
  }

  /** Apply acknowledged/native state and disable controls while a command is pending. */
  #updateUI() {
    for (const state of this._hudState.values()) {
      if (state.runeColorEl?.style) state.runeColorEl.style.transform = `rotate(${state.angleColor}deg)`;
      if (state.countColorEl) state.countColorEl.textContent = String(state.stepColor);
      if (state.runeRotateEl?.style) state.runeRotateEl.style.transform = `rotate(${state.angleRotation}deg)`;
      if (state.countRotateEl) state.countRotateEl.textContent = String(state.stepRotation);
      state.dialGridEl?.classList.toggle("fb-inactive", !this.#canUseDials(state));
      for (const button of state.rowEl?.querySelectorAll('[data-action="rotatecolor"], [data-action="rotaterotation"]') ?? []) {
        button.disabled = state.pending || !this.#canUseDials(state);
      }
      if (state.toggleEl) {
        state.toggleEl.disabled = state.pending;
        const emitting = state.beam.enabled !== false && state.beam.active !== false;
        state.toggleEl.textContent = emitting ? "Switch beam off" : "Switch beam on";
        state.toggleEl.setAttribute("aria-pressed", String(emitting));
      }
      const image = activatorImage(state);
      if (image) state.activatorImgEl?.setAttribute("src", image);
      if (state.activatorImgEl) state.activatorImgEl.hidden = !image;
      if (state.activatorFallbackEl) state.activatorFallbackEl.hidden = Boolean(image);
      state.activatorEl?.setAttribute("aria-pressed", String(state.hudActive));
    }
  }

  /** Honor the local activator without treating it as an authorization rule. */
  #canUseDials(state) {
    return !state.useHudActivatorButton || Boolean(state.hudActive);
  }
}

/** Use the current-state image, the other configured image, or the square button's fallback glyph. */
function activatorImage(state) {
  return state.hudActive ? state.hudActivatorOnImg || state.hudActivatorOffImg
    : state.hudActivatorOffImg || state.hudActivatorOnImg;
}

/** Build template descriptors for the configured color/rotation mode bits. */
export function buildHudDialModel(state) {
  const radials = [];
  if (state.mode & 1) radials.push({ id: "color", kind: "color", label: "Color", img: state.hudDialColorImg,
    shadowImg: state.hudDialColorShadowImg, steps: state.stepsColor, step: state.stepColor, canIncrement: !state.pending, angleDeg: state.angleColor });
  if (state.mode & 2) radials.push({ id: "rotation", kind: "rotation", label: "Rotation", img: state.hudDialRotationImg,
    shadowImg: state.hudDialRotationShadowImg, steps: state.stepsRotation, step: state.stepRotation, canIncrement: !state.pending, angleDeg: state.angleRotation });
  return radials;
}

/** Clamp stored dial indices and counts to the range supported by the rendered controls. */
function clampInt(value, min, max, fallback) {
  const number = Number.isFinite(Number(value)) ? Number(value) : fallback;
  return Math.max(min, Math.min(max, Math.floor(number)));
}

/** Display a finite heading in [0, 360), including negative emitter offsets. */
function normalizeAngle(value) {
  return ((value % 360) + 360) % 360;
}
