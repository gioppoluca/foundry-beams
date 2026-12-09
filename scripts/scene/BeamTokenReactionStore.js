import { normalizeReceiverFilter } from "./BeamReceiverFilter.js";
/** GM-owned receiver configuration. Token motion never rewrites this Scene flag. */
import { MODULE_ID } from "../utils/constants.js";

export const TOKEN_REACTIONS_KEY = "tokenReactions";
export const DEFAULT_TOKEN_REACTION = Object.freeze({ isReactive: false, macro: "", isReactiveExit: false, macroExit: "", filterEmitters: false, emitterTokenUuids: Object.freeze([]) });

export class BeamTokenReactionStore {
  /** Read detached entries; an array keeps Token UUID dots out of Foundry update paths. */
  static getAll(scene) {
    const entries = scene?.getFlag(MODULE_ID, TOKEN_REACTIONS_KEY) ?? [];
    if (!Array.isArray(entries)) throw new Error("Invalid beam Token receiver data: expected an array.");
    return foundry.utils.deepClone(entries);
  }

  /** Return the current complete settings, including disabled targets retained for later use. */
  static get(scene, tokenUuid) {
    const entry = this.getAll(scene).find(item => item.tokenUuid === tokenUuid);
    return entry ? this.normalize(entry.config) : { ...DEFAULT_TOKEN_REACTION };
  }

  /** A disabled receiver with saved targets still needs a copy identity marker. */
  static has(scene, tokenUuid) {
    return this.getAll(scene).some(entry => entry.tokenUuid === tokenUuid);
  }

  /** Validate a complete configuration before a GM command changes any world data. */
  static normalize(config = {}) {
    if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Invalid Token receiver configuration.");
    for (const key of Object.keys(config)) {
      if (!Object.hasOwn(DEFAULT_TOKEN_REACTION, key)) throw new Error("Unsupported Token receiver field: " + key);
      if (typeof config[key] !== typeof DEFAULT_TOKEN_REACTION[key]) throw new Error("Invalid Token receiver field: " + key);
    }
    const clean = { ...DEFAULT_TOKEN_REACTION, ...config };
    Object.assign(clean, normalizeReceiverFilter(config));
    clean.macro = clean.macro.trim(); clean.macroExit = clean.macroExit.trim();
    if (clean.macro.length > 2048 || clean.macroExit.length > 2048) throw new Error("Token receiver target is too long.");
    if ((clean.isReactive && !clean.macro) || (clean.isReactiveExit && !clean.macroExit)) throw new Error("Enabled Token reactions need a Macro or Tile target.");
    return clean;
  }

  /** Replace one receiver inside the existing per-Scene command queue; empty settings remove its entry. */
  static async set(scene, tokenUuid, config) {
    const clean = this.normalize(config), current = this.getAll(scene);
    const existing = current.find(item => item.tokenUuid === tokenUuid);
    if (existing && JSON.stringify(existing.config) === JSON.stringify(clean)) return clean;
    const entries = current.filter(item => item.tokenUuid !== tokenUuid);
    if (clean.isReactive || clean.isReactiveExit || clean.macro || clean.macroExit || clean.filterEmitters || clean.emitterTokenUuids.length) entries.push({ tokenUuid, config: clean });
    await this.replaceAll(scene, entries);
    return clean;
  }

  /** Remove a deleted receiver without touching other tokens or their emitted definitions. */
  static async remove(scene, tokenUuid) {
    await this.replaceAll(scene, this.getAll(scene).filter(entry => entry.tokenUuid !== tokenUuid));
  }

  /** Commit a validated copy/rebind plan only on the elected writer; no-op updates avoid broadcasts. */
  static async replaceAll(scene, entries) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf) throw new Error("Only the active GM can write Token receiver settings.");
    const seen = new Set();
    const clean = entries.map(entry => {
      if (!/^Scene\.[^.]+\.Token\.[^.]+$/.test(entry.tokenUuid ?? "") || seen.has(entry.tokenUuid)) throw new Error("Invalid or duplicate Token receiver identity.");
      seen.add(entry.tokenUuid);
      return { tokenUuid: entry.tokenUuid, config: this.normalize(entry.config) };
    });
    if (JSON.stringify(this.getAll(scene)) !== JSON.stringify(clean)) await scene.setFlag(MODULE_ID, TOKEN_REACTIONS_KEY, clean);
    return clean;
  }
}
