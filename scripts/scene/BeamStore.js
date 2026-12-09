/**
 * Persistent beam definitions for one Scene. The store owns the flag format,
 * local write queue and per-Token ordinals. Runtime instances and GPU resources
 * belong elsewhere; Token documents only carry the optional HUD summary.
 */
import {
  DEFAULT_BEAM_MAX_BOUNCES,
  DEFAULT_BEAM_MAX_DISTANCE,
  DEFAULT_BEAM_STYLE,
  DEFAULT_BEAM_WIDTH,
  FLAGS_KEY,
  MODULE_ID
} from "../utils/constants.js";

import { logger } from "../utils/logger.js";
import { resolveBeamAudio } from "../audio/BeamAudioSettings.js";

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

export class BeamStore {
  static #writes = new Map();

  /** Serialize read/modify/write commands on this client, including ordinal allocation. */
  static async #mutate(scene, operation) {
    if (!scene) throw new Error("A Scene is required.");
    const previous = this.#writes.get(scene.id) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      const beams = this.getAll(scene);
      const result = operation(beams);
      await this.#write(scene, beams);
      return result;
    });
    this.#writes.set(scene.id, task);
    try { return await task; }
    finally { if (this.#writes.get(scene.id) === task) this.#writes.delete(scene.id); }
  }

  // IDs contain Token UUID dots. Store an array rather than object keys that
  // Foundry's update helpers could interpret as nested property paths.
  static #read(scene) {
    if (!scene) return [];
    const value = scene.getFlag(MODULE_ID, FLAGS_KEY);
    if (!value) return [];
    if (!Array.isArray(value)) throw new Error("Invalid Foundry Beams scene data: expected an array.");
    return value.map(cloneDefinition);
  }

  /**
   * Persist a cloned definition array as one Scene flag update. The caller must have Scene write permission.
   */
  static async #write(scene, beams) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf) throw new Error("Only the active GM can write beam definitions.");
    if (!scene) throw new Error("Cannot save beam flags without a scene.");
    if (!Array.isArray(beams)) throw new Error("Beam scene flags must be an array.");
    const clean = beams.map(cloneDefinition);
    await scene.setFlag(MODULE_ID, FLAGS_KEY, clean);
    logger.debug("Beam flags saved", { sceneId: scene.id, count: clean.length });
    return clean;
  }

  /**
   * Return detached definitions for a Scene so callers cannot mutate the persisted array by reference.
   */
  static getAll(scene = canvas?.scene) {
    return this.#read(scene);
  }

  /**
   * Find one definition by stable beam ID, returning null if it no longer exists.
   */
  static get(scene = canvas?.scene, id) {
    return this.getAll(scene).find(beam => beam.id === id) ?? null;
  }

  /**
   * Return all definitions whose emitter UUID matches the supplied TokenDocument UUID.
   */
  static getForToken(scene = canvas?.scene, originTokenUuid) {
    if (!originTokenUuid) return [];
    return this.getAll(scene).filter(beam => beam.originTokenUuid === originTokenUuid);
  }

  /**
   * Test for any configured beam, including definitions that are currently disabled.
   */
  static hasForToken(scene = canvas?.scene, originTokenUuid) {
    return this.getForToken(scene, originTokenUuid).length > 0;
  }

  /**
   * Test whether an emitter has at least one enabled definition.
   */
  static hasEnabledForToken(scene = canvas?.scene, originTokenUuid) {
    return this.getForToken(scene, originTokenUuid).some(beam => beam.enabled !== false);
  }

  /**
   * Find the lowest unused ordinal for an emitter. Creation calls this inside the local write queue.
   */
  static nextOrdinalForToken(scene, originTokenUuid) {
    const used = this.getAll(scene)
      .filter(beam => beam.originTokenUuid === originTokenUuid)
      .map(beam => Number(beam.ordinal))
      .filter(Number.isFinite);

    let ordinal = 0;
    while (used.includes(ordinal)) ordinal++;
    return ordinal;
  }

  /**
   * Combine the full emitter UUID and ordinal into the stable Scene-backed beam identifier.
   */
  static buildBeamId(originTokenUuid, ordinal) {
    return `${originTokenUuid}:${ordinal}`;
  }

  /**
   * Build a fresh persistent definition with geometry, material, HUD and metadata defaults.
   * This does not write Documents or import the original token-backed format.
   */
  static normalizeBeamForTokenSource(tokenSource, data = {}, scene = canvas?.scene) {
    if (!tokenSource?.uuid) throw new Error("createBeamForToken requires token source data.");
    if (!scene) throw new Error("createBeamForToken requires an active scene.");

    const originTokenUuid = tokenSource.uuid;
    const ordinal = Number.isInteger(data.ordinal)
      ? data.ordinal
      : this.nextOrdinalForToken(scene, originTokenUuid);

    const id = data.id ?? this.buildBeamId(originTokenUuid, ordinal);
    const style = data.style ?? { type: DEFAULT_BEAM_STYLE, config: {} };

    return {
      id,
      originTokenUuid,
      ordinal,
      angleOffset: Number(data.angleOffset ?? 0),
      maxDistance: Number(data.maxDistance ?? DEFAULT_BEAM_MAX_DISTANCE),
      maxBounces: Number(data.maxBounces ?? DEFAULT_BEAM_MAX_BOUNCES),
      beamOffset: Number(data.beamOffset ?? 0),
      beamWidth: Number(data.beamWidth ?? DEFAULT_BEAM_WIDTH),
      hasRegion: Boolean(data.hasRegion),
      elevationOffset: Number(data.elevationOffset ?? 0),
      enabled: data.enabled !== false,
      // Enabled is the configuration switch; active is the emission switch.
      // Missing active values in existing rework definitions mean active.
      active: data.active !== false,
      style: {
        type: style.type ?? DEFAULT_BEAM_STYLE,
        config: foundry.utils.deepClone(style.config ?? {})
      },
      hud: normalizeHud(data.hud),
      // Keep old silent definitions untouched, and retain configured audio when copying an emitter.
      ...(data.audio === undefined ? {} : { audio: resolveBeamAudio(data.audio) }),
      metadata: foundry.utils.deepClone(data.metadata ?? {})
    };
  }

  /**
   * Adapt a live Token to the definition builder without reading its transient rendered pose.
   */
  static normalizeBeamForToken(token, data = {}, scene = canvas?.scene) {
    const tokenSource = {
      uuid: token?.document?.uuid,
      rotation: token?.document?.rotation ?? 0,
      elevation: token?.document?.elevation ?? 0
    };
    return this.normalizeBeamForTokenSource(tokenSource, data, scene);
  }

  /**
   * Allocate an ordinal and insert or replace a definition within this client's serialized Scene mutation.
   */
  static async createForTokenSource(tokenSource, data = {}, scene = canvas?.scene) {
    return this.#mutate(scene, beams => {
      const beam = this.normalizeBeamForTokenSource(tokenSource, data, scene);
      const index = beams.findIndex(existing => existing.id === beam.id);
      if (index >= 0) beams[index] = beam;
      else beams.push(beam);
      return beam;
    });
  }

  /**
   * Adapt a live Token to the Token-source creation path used by the store.
   */
  static async createForToken(token, data = {}, scene = canvas?.scene) {
    const source = { uuid: token.document.uuid, rotation: token.document.rotation };
    return this.createForTokenSource(source, data, scene);
  }

  /**
   * Copy one emitter's detached definitions in a single Scene mutation.
   * Repeated create notifications must not append another set or overwrite edits.
   * IDs and ordinals belong to the new instance; all user configuration is cloned.
   */
  static async copyForTokenSource(tokenSource, definitions, scene) {
    return this.#mutate(scene, beams => {
      const existing = beams.filter(beam => beam.originTokenUuid === tokenSource.uuid);
      if (existing.length) return { created: false, beams: existing };
      const copies = definitions.map((definition, ordinal) => {
        const data = cloneDefinition(definition);
        delete data.id;
        delete data.originTokenUuid;
        data.ordinal = ordinal;
        return this.normalizeBeamForTokenSource(tokenSource, data, scene);
      });
      beams.push(...copies);
      return { created: true, beams: copies };
    });
  }

  /**
   * Build the exact next definition without writing. The editor replaces its
   * material choices; API patches to the same material can still merge custom
   * parameters. Changing material retains only common colors/backend before
   * applying the new overrides, so layers and uniforms never cross materials.
   */
  static mergeDefinition(beam, patch = {}, { replaceStyleConfig = false } = {}) {
    const next = foundry.utils.mergeObject(beam, patch, { inplace: false });
    if (replaceStyleConfig) {
      if (!patch.style?.config || typeof patch.style.config !== "object" || Array.isArray(patch.style.config)) {
        throw new Error("Replacing material settings requires a complete style.config object.");
      }
      // Assign after the outer merge: merging {} alone would retain old keys.
      next.style.config = foundry.utils.deepClone(patch.style.config);
    } else if (patch.style?.type !== undefined && patch.style.type !== beam.style?.type) {
      const common = {};
      for (const key of ["colorHex", "detailColorHex", "particleBackend"]) {
        if (beam.style?.config?.[key] !== undefined) common[key] = foundry.utils.deepClone(beam.style.config[key]);
      }
      next.style.config = foundry.utils.mergeObject(common, patch.style.config ?? {}, { inplace: false });
    }
    next.beamWidth = Number(next.beamWidth ?? DEFAULT_BEAM_WIDTH);
    next.enabled = next.enabled !== false;
    next.active = next.active !== false;
    next.hud = normalizeHud(next.hud);
    return next;
  }

  /** Merge a patch against the latest queued definition, optionally replacing material choices in full. */
  static async update(scene = canvas?.scene, id, patch = {}, options = {}) {
    return this.#mutate(scene, beams => {
      const index = beams.findIndex(beam => beam.id === id);
      if (index < 0) throw new Error("Unknown beam: " + id);
      const next = this.mergeDefinition(beams[index], patch, options);
      beams[index] = next;
      return next;
    });
  }

  /** Apply a validated group of patches in one Scene update, preserving unrelated definitions. */
  static async updateMany(scene, patches) {
    return this.#mutate(scene, beams => {
      const updated = [], seen = new Set();
      for (const { id, patch } of patches) {
        if (seen.has(id)) throw new Error("Duplicate beam in batch: " + id);
        seen.add(id);
        const index = beams.findIndex(beam => beam.id === id);
        if (index < 0) throw new Error("Unknown beam: " + id);
        const next = this.mergeDefinition(beams[index], patch);
        beams[index] = next;
        updated.push(next);
      }
      return updated;
    });
  }

  /** Remove an emitter's definitions in one mutation, including cleanup after Token deletion. */
  static async deleteForToken(scene, tokenUuid) {
    return this.#mutate(scene, beams => {
      let removed = 0;
      for (let index = beams.length - 1; index >= 0; index--) {
        if (beams[index].originTokenUuid !== tokenUuid) continue;
        beams.splice(index, 1); removed++;
      }
      return removed;
    });
  }

  /**
   * Remove a definition by ID and return whether it existed. Runtime and Region cleanup happen during reconciliation.
   */
  static async delete(scene = canvas?.scene, id) {
    return this.#mutate(scene, beams => {
      const index = beams.findIndex(beam => beam.id === id);
      if (index < 0) return false;
      beams.splice(index, 1);
      return true;
    });
  }

  /**
   * Remove every definition through the same serialized Scene write path.
   */
  static async clear(scene = canvas?.scene) {
    return this.#mutate(scene, beams => { beams.length = 0; });
  }

  /** Replace a validated Scene-copy plan in one write, inside both store and active-GM command queues. */
  static async replaceAll(scene, definitions) {
    return this.#mutate(scene, beams => {
      const next = definitions.map(cloneDefinition);
      beams.splice(0, beams.length, ...next);
      return next;
    });
  }

}

/**
 * Clone a stored definition without absolute pose fields left by early rework builds.
 * Geometry now follows the Token plus angleOffset/elevationOffset. Reinterpreting
 * an old angle or elevation as an offset would move an already configured beam.
 * Strip only these retired top-level fields; material config and metadata may
 * use the same names and must remain untouched. Reads never write to the Scene;
 * the next successful mutation persists the cleaned definitions.
 */
function cloneDefinition(beam) {
  const definition = foundry.utils.deepClone(beam);
  for (const key of ["angle", "angleMode", "elevation"]) delete definition[key];
  return definition;
}

/**
 * Sanitize palette, image paths and dial indices into the supported persistent HUD schema.
 */
function normalizeHud(hud = {}) {
  const source = hud ?? {};
  const colors = Array.isArray(source.colors) && source.colors.length
    ? source.colors.map(color => normalizeHexColor(color)).filter(Boolean)
    : [...DEFAULT_HUD.colors];

  const rotationSteps = clampInt(source.hudRotationSteps, 1, 360, DEFAULT_HUD.hudRotationSteps);

  return {
    playerControl: ["owners", "everyone", "none"].includes(source.playerControl) ? source.playerControl : DEFAULT_HUD.playerControl,
    controlHudMode: clampInt(source.controlHudMode, 0, 3, DEFAULT_HUD.controlHudMode),
    hudDialColorImg: String(source.hudDialColorImg ?? DEFAULT_HUD.hudDialColorImg),
    hudDialRotationImg: String(source.hudDialRotationImg ?? DEFAULT_HUD.hudDialRotationImg),
    hudDialColorShadowImg: String(source.hudDialColorShadowImg ?? DEFAULT_HUD.hudDialColorShadowImg),
    hudDialRotationShadowImg: String(source.hudDialRotationShadowImg ?? DEFAULT_HUD.hudDialRotationShadowImg),
    colors: colors.length ? colors : [...DEFAULT_HUD.colors],
    hudUseActivatorButton: Boolean(source.hudUseActivatorButton),
    hudActivatorOffImg: String(source.hudActivatorOffImg ?? DEFAULT_HUD.hudActivatorOffImg),
    hudActivatorOnImg: String(source.hudActivatorOnImg ?? DEFAULT_HUD.hudActivatorOnImg),
    hudRotationSteps: rotationSteps,
    hudColorStep: clampInt(source.hudColorStep, 0, Math.max(0, colors.length - 1), DEFAULT_HUD.hudColorStep),
    hudRotationStep: clampInt(source.hudRotationStep, 0, rotationSteps - 1, DEFAULT_HUD.hudRotationStep)
  };
}

/**
 * Convert a finite number to an integer within the allowed range, or use the supplied fallback.
 */
function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/**
 * Accept a six-digit RGB color with or without a hash and return its canonical CSS form.
 */
function normalizeHexColor(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return null;
}
