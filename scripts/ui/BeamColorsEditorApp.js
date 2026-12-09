/** HUD color palette editor. Changes are saved through BeamService on the Scene definition. */
import { BeamService } from "../core/BeamService.js";
import { BeamStore } from "../scene/BeamStore.js";
import { MODULE_ID } from "../utils/constants.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const DEFAULT_COLORS = ["#ffffff"];

/**
 * Open a palette editor for one Scene-backed beam, optionally notifying its parent window after saving.
 */
export function openBeamColorsEditor({ scene, beamId, onSave } = {}) {
  if (!scene || !beamId) return;
  new BeamColorsEditorApp({ scene, beamId, onSave }).render(true);
}

class BeamColorsEditorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "foundry-beams-colors-editor-{id}",
    classes: ["foundry-beams", "fb-colors-editor"],
    window: { title: "Beam Colors", resizable: true },
    position: { width: 520, height: "auto" }
  };

  static PARTS = {
    main: {
      id: "main",
      template: `modules/${MODULE_ID}/templates/hud/beam-colors-editor.hbs`
    }
  };

  /**
   * Copy the current palette into local draft state; editing the window does not immediately persist colors.
   */
  constructor({ scene, beamId, onSave } = {}) {
    super();
    this.scene = scene;
    this.beamId = beamId;
    this.onSave = typeof onSave === "function" ? onSave : null;

    const beam = BeamStore.get(scene, beamId) ?? {};
    const initial = Array.isArray(beam.hud?.colors) ? beam.hud.colors : [];
    this.colorsDraft = initial.length ? initial.map(color => normalizeHex(color) ?? "#ffffff") : [...DEFAULT_COLORS];
  }

  /**
   * Build color rows and picker capability flags for the template from the current draft.
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      colors: this.colorsDraft.map((color, index) => ({
        index,
        value: normalizeHex(color) ?? "#ffffff"
      })),
      count: this.colorsDraft.length,
      hasColorPicker: Boolean(customElements?.get?.("color-picker"))
    };
  }

  /**
   * Bind draft editing, insertion, deletion, save and cancel controls to the newly rendered DOM.
   */
  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element?.root ?? this.element;
    if (!root) return;

    root.querySelector('[data-action="add"]')?.addEventListener("click", event => {
      event.preventDefault();
      this.colorsDraft.push("#ffffff");
      this.render({ force: true });
    });

    root.querySelectorAll('[data-action="delete"]').forEach(button => {
      button.addEventListener("click", event => {
        event.preventDefault();
        const index = Number(event.currentTarget.dataset.index);
        if (!Number.isInteger(index)) return;

        this.colorsDraft.splice(index, 1);
        if (!this.colorsDraft.length) this.colorsDraft.push("#ffffff");
        this.render({ force: true });
      });
    });

    root.querySelectorAll('color-picker[data-index], input[type="color"][data-index]').forEach(input => {
      // Keep changes in draft memory until the user presses Save.
      const handler = () => {
        const index = Number(input.dataset.index);
        if (!Number.isInteger(index)) return;
        const value = normalizeHex(input.value) ?? "#ffffff";
        this.colorsDraft[index] = value;
        const row = root.querySelector(`.fb-color-row[data-index="${index}"]`);
        row?.querySelector("[data-role='hex']")?.replaceChildren(value);
      };

      input.addEventListener("change", handler);
      input.addEventListener("input", handler);
    });

    root.querySelector('[data-action="save"]')?.addEventListener("click", async event => {
      event.preventDefault();
      await this.#persistAndClose();
    });

    root.querySelector('[data-action="cancel"]')?.addEventListener("click", event => {
      event.preventDefault();
      this.close();
    });
  }

  /**
   * Save the sanitized palette and selected color through BeamService, then notify the parent and close.
   */
  async #persistAndClose() {
    const beam = BeamStore.get(this.scene, this.beamId);
    if (!beam) return this.close();

    let colors = this.colorsDraft.map(normalizeHex).filter(Boolean);
    if (!colors.length) colors = [...DEFAULT_COLORS];

    const colorStep = clampInt(beam.hud?.hudColorStep, 0, colors.length - 1, 0);
    const colorHex = colors[colorStep] ?? colors[0] ?? "#ffffff";
    const width = Number(beam.beamWidth ?? beam.metadata?.width ?? beam.style?.config?.baseLine?.width ?? 8);

    await BeamService.updateBeam(this.beamId, {
      hud: {
        ...(beam.hud ?? {}),
        colors,
        hudColorStep: colorStep
      },
      style: {
        ...(beam.style ?? {}),
        config: {
          ...(beam.style?.config ?? {}),
          colorHex,
          baseLine: {
            ...(beam.style?.config?.baseLine ?? {}),
            color: hexToNumber(colorHex),
            width
          }
        }
      },
      metadata: {
        ...(beam.metadata ?? {}),
        colorHex,
        width
      }
    }, { scene: this.scene, refresh: true });

    try {
      this.onSave?.(colors);
    } catch (err) {
      console.warn(`${MODULE_ID} | color editor onSave failed`, err);
    }

    return this.close();
  }
}

/**
 * Clamp a palette index to a valid integer after colors have been removed.
 */
function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.floor(n);
  return Math.max(min, Math.min(max, i));
}

/**
 * Validate six-digit RGB input and normalize its CSS spelling, returning null for invalid values.
 */
function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return null;
}

/**
 * Convert a validated CSS color to the numeric RGB value consumed by PIXI.
 */
function hexToNumber(value) {
  return parseInt((normalizeHex(value) ?? "#ffffff").slice(1), 16);
}
