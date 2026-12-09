/**
 * Scene Region synchronization for beam areas.
 *
 * A beam Region is a persistent Foundry Region document used only as a behavior
 * container. During beam recalculation we replace its shapes with rectangles
 * matching the current beam path, but we do not delete/recreate the Region so
 * configured behaviors are preserved.
 */
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

const REGION_FLAG_SCOPE = "region";

/**
 * Synchronizes one beam Region with the current calculated beam path.
 */
export class BeamRegionManager {
  static #creating = new Map();

  /**
   * Copy configurable Region data and behaviors onto a new emitter's own Region.
   * Geometry, level membership and elevation are derived from the new path, never
   * copied from the old coordinates. Embedded behavior IDs must also be new.
   */
  static async copyConfiguration({ sourceScene, sourceBeam, scene, beam, tokenSource }) {
    const source = this.#findRegion(sourceScene, sourceBeam);
    if (!source) return null;
    const config = foundry.utils.deepClone(source.toObject());
    const behaviors = (config.behaviors ?? []).map(behavior => {
      const copy = foundry.utils.deepClone(behavior);
      delete copy._id;
      delete copy._stats;
      return copy;
    });
    for (const key of ["_id", "_stats", "name", "shapes", "elevation", "levels", "tokens", "behaviors"]) delete config[key];
    const region = await this.#getOrCreateRegion(scene, beam, tokenSource);
    config.flags ??= {};
    config.flags[MODULE_ID] = {
      ...(config.flags[MODULE_ID] ?? {}),
      [REGION_FLAG_SCOPE]: foundry.utils.deepClone(region.getFlag(MODULE_ID, REGION_FLAG_SCOPE))
    };
    await region.update(config);
    if (behaviors.length) await region.createEmbeddedDocuments("RegionBehavior", behaviors);
    return region;
  }

  /**
   * Creates the Region when missing and replaces only its shapes/elevation.
   */
  static async syncForBeam({ scene = canvas?.scene, beam, tokenSource, shapes = [] } = {}) {
    if (!scene || !beam?.id) return null;
    if (!beam.hasRegion) return this.clearForBeam({ scene, beam });
    if (!game.users?.activeGM?.isSelf) return null;

    const region = await this.#getOrCreateRegion(scene, beam, tokenSource);
    if (!region) return null;

    const regionShapes = this.#normalizeShapes(shapes);
    const elevation = this.#buildElevation(tokenSource, beam);

    logger.debug("Beam region sync", {
      beamId: beam.id,
      regionId: region.id,
      shapeCount: regionShapes.length,
      elevation
    });

    const levels = [tokenSource.levelId];
    // Native DataModels add defaults; compare the geometry we own, not their
    // full serialization, or a mere observer change would write Regions again.
    if (shapeKey(region.shapes) === shapeKey(regionShapes)
      && region.elevation.bottom === elevation.bottom && region.elevation.top === elevation.top
      && JSON.stringify([...region.levels].sort()) === JSON.stringify(levels)) return region;
    return region.update({ shapes: regionShapes, elevation, levels });
  }

  /**
   * Removes beam area shapes without deleting the Region or its behaviors.
   */
  static async clearForBeam({ scene = canvas?.scene, beam } = {}) {
    if (!scene || !beam?.id) return null;
    if (!game.users?.activeGM?.isSelf) return null;

    const region = this.#findRegion(scene, beam);
    if (!region || !region.shapes.length) return null;

    logger.debug("Beam region clear shapes", {
      beamId: beam.id,
      regionId: region.id
    });

    return region.update({ shapes: [] });
  }

  /** Reconcile only module-owned Regions, including after a cold scene load. */
  static async clearInactive(scene, beams) {
    if (!game.users.activeGM?.isSelf) return;
    const definitions = new Map(beams.map(beam => [beam.id, beam]));
    for (const region of scene.regions) {
      const id = region.getFlag(MODULE_ID, "region.beamId");
      if (!id) continue;
      const beam = definitions.get(id);
      if (!beam) await region.delete();
      else if (beam.enabled === false || beam.active === false || !beam.hasRegion) await this.clearForBeam({ scene, beam });
    }
  }

  /**
   * Opens Foundry's native Region configuration sheet on the behavior tab.
   */
  static async openConfig({ scene = canvas?.scene, beam, tokenSource } = {}) {
    if (!scene || !beam?.id) return null;

    const region = await this.#getOrCreateRegion(scene, beam, tokenSource);
    if (!region) return null;

    const RegionConfig = foundry.applications.sheets.RegionConfig;
    if (!RegionConfig) {
      ui.notifications?.warn("Region configuration sheet is not available in this Foundry version.");
      return region;
    }

    const app = new RegionConfig({ document: region });
    const rendered = await app.render({ force: true });

    const element = rendered?.element ?? app.element;
    const root = element?.[0] ?? element;
    root?.querySelector?.('section.tab.region-behaviors')?.classList?.add?.("active");

    return region;
  }

  /**
   * Returns an existing beam Region or creates an empty one when missing.
   */
  static async #getOrCreateRegion(scene, beam, tokenSource) {
    const existing = this.#findRegion(scene, beam);
    if (existing) return existing;
    const key = `${scene.id}:${beam.id}`;
    const pending = this.#creating.get(key);
    if (pending) return pending;
    // Native Scene updates can start a redraw while the copy command is still
    // transferring behaviors. Both paths must share one in-flight creation.
    const task = this.#createRegion(scene, beam, tokenSource);
    this.#creating.set(key, task);
    try { return await task; }
    finally { if (this.#creating.get(key) === task) this.#creating.delete(key); }
  }

  /** Create the empty identity container; reconciliation supplies current shapes and native embedded IDs. */
  static async #createRegion(scene, beam, tokenSource) {

    const regionData = {
      shapes: [],
      elevation: this.#buildElevation(tokenSource, beam),
      levels: [tokenSource.levelId],
      name: this.#regionName(beam, tokenSource),
      visibility: 2,
      flags: {
        [MODULE_ID]: {
          [REGION_FLAG_SCOPE]: {
            beamId: beam.id,
            originTokenUuid: beam.originTokenUuid,
            ordinal: beam.ordinal ?? 0
          }
        }
      }
    };

    const created = await scene.createEmbeddedDocuments("Region", [regionData]);
    const region = created?.[0] ?? null;

    logger.info("Beam region created", {
      beamId: beam.id,
      regionId: region?.id ?? null,
      name: regionData.name
    });

    return region;
  }

  /**
   * Finds a Region by its stable beam id flag.
   */
  static #findRegion(scene, beam) {
    const regions = scene?.regions;
    if (!regions || !beam?.id) return null;

    return regions.find?.(region => region.getFlag?.(MODULE_ID, `${REGION_FLAG_SCOPE}.beamId`) === beam.id) ?? null;
  }

  /**
   * Uses only Region-ready shapes emitted by BeamPathCalculator.
   */
  static #normalizeShapes(shapes = []) {
    return Array.isArray(shapes) ? foundry.utils.deepClone(shapes) : [];
  }

  /**
   * Keeps region elevation aligned with the beam emission elevation.
   */
  static #buildElevation(tokenSource, beam) {
    const elevation = Number(tokenSource.elevation) + Number(beam.elevationOffset ?? 0);
    return { bottom: elevation, top: elevation };
  }

  /**
   * Builds a human-readable but deterministic Region name for one beam.
   */
  static #regionName(beam, tokenSource = null) {
    const tokenName = tokenSource?.name ?? "Token";
    const ordinal = Number(beam?.ordinal ?? 0) + 1;
    return `Beam-${tokenName}-${ordinal}-Region`;
  }
}

/**
 * Compare only module-owned polygon geometry, ignoring defaults added by Foundry DataModels.
 */
function shapeKey(shapes) {
  return JSON.stringify(shapes.map(shape => {
    const value = shape.toObject?.() ?? shape;
    return {
      type: value.type, points: value.points,
      hole: Boolean(value.hole), rotation: Number(value.rotation ?? 0)
    };
  }));
}
