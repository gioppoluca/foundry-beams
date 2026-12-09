/** Built-in style catalog. IDs are persisted on Scene definitions, so keep them stable. */
import { DEFAULT_BEAM_STYLE } from "../utils/constants.js";
import { registerAllBeamStyles } from "../beam-styles/index.js";

const registry = new Map();
let defaultsRegistered = false;

export class BeamStyleRegistry {
  /**
   * Validate the style contract and reject duplicate IDs before adding a concrete style class.
   */
  static register(styleClass) {
    if (!styleClass?.id) throw new Error("Cannot register a beam style type without an id.");
    if (typeof styleClass.createEffect !== "function" || typeof styleClass.resolveConfig !== "function") {
      throw new Error(`Beam style type ${styleClass.id} must implement createEffect(context) and resolveConfig(context).`);
    }

    if (registry.has(styleClass.id)) throw new Error("Duplicate beam style: " + styleClass.id);
    registry.set(styleClass.id, styleClass);
    return styleClass;
  }

  /**
   * Load built-in classes once; registration is local and must happen on every client.
   */
  static registerDefaults() {
    if (defaultsRegistered) return;
    defaultsRegistered = true;
    registerAllBeamStyles(this);
  }

  /**
   * Resolve a persisted style ID, loading defaults lazily. Unknown IDs fail explicitly.
   */
  static get(styleId = DEFAULT_BEAM_STYLE) {
    this.registerDefaults();

    const requested = styleId ?? DEFAULT_BEAM_STYLE;
    const styleClass = registry.get(requested);
    if (styleClass) return styleClass;

    throw new Error("Unknown beam style: " + requested);
  }

  /**
   * Return lightweight catalog entries for selectors without exposing mutable registry storage.
   */
  static list() {
    this.registerDefaults();

    return [...registry.values()].map(styleClass => ({
      id: styleClass.id,
      label: styleClass.label ?? styleClass.id,
      family: styleClass.family ?? null
    }));
  }
}