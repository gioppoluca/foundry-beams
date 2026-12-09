/**
 * Rebind beam and Token-receiver data already embedded in a newly copied Scene.
 * The copied Token markers preserve source UUIDs even when Foundry regenerates
 * embedded IDs. No live source Scene, name matching or renderer copy is needed.
 */
import { BeamStore } from "./BeamStore.js";
import { MODULE_ID, FLAGS_KEY } from "../utils/constants.js";
import { BeamTokenReactionStore } from "./BeamTokenReactionStore.js";

export class BeamSceneCopies {
  /**
   * Prepare only the pending new Scene before native embedded-ID allocation.
   * Seed missing source hints while original Token IDs are still available and
   * leave derived beam areas empty until their new identities/paths are ready.
   * Unrelated Regions, including map Surface Regions, are preserved verbatim.
   */
  static prepareCreate(document) {
    const definitions = BeamStore.getAll(document);
    const reactions = BeamTokenReactionStore.getAll(document);
    if (!definitions.length && !reactions.length) return;
    const data = document.toObject(), beamIds = new Set(definitions
      .filter(beam => typeof beam.id === "string" && beam.id).map(beam => beam.id));
    let changed = false;
    for (const token of data.tokens ?? []) {
      if (token.flags?.[MODULE_ID]?.beam?.emitterUuid) continue;
      const matches = definitions.filter(beam => typeof beam.originTokenUuid === "string"
        && beam.originTokenUuid.endsWith(`.Token.${token._id}`));
      const sources = new Set(matches.map(beam => beam.originTokenUuid));
      for (const receiver of reactions) if (receiver.tokenUuid?.endsWith(`.Token.${token._id}`)) sources.add(receiver.tokenUuid);
      if (sources.size !== 1) continue;
      token.flags ??= {}; token.flags[MODULE_ID] ??= {};
      token.flags[MODULE_ID].beam = { hasBeams: matches.length > 0, beamCount: matches.length, emitterUuid: [...sources][0] };
      changed = true;
    }
    for (const region of data.regions ?? []) {
      const id = region.flags?.[MODULE_ID]?.region?.beamId;
      if (typeof id !== "string" || !beamIds.has(id) || !region.shapes?.length) continue;
      region.shapes = []; changed = true;
    }
    if (changed) document.updateSource({ tokens: data.tokens ?? [], regions: data.regions ?? [] });
  }

  /** Identify copied definitions cheaply before marker repair or runtime cleanup can discard their links. */
  static needsRebind(scene) {
    const definitions = scene?.getFlag(MODULE_ID, FLAGS_KEY);
    const identities = (Array.isArray(definitions) ? definitions.map(beam => beam?.originTokenUuid) : [])
      .concat(BeamTokenReactionStore.getAll(scene).map(receiver => receiver.tokenUuid));
    return identities.some(identity => {
      const sourceScene = /^Scene\.([^.]+)\.Token\.[^.]+$/.exec(identity ?? "")?.[1];
      return sourceScene && sourceScene !== scene.id;
    });
  }

  /**
   * Build a complete local identity map before changing any Document.
   * UUID hints handle regenerated embedded IDs; retained Token IDs are a precise
   * fallback. Ambiguous/missing emitters fail rather than bind to a similar name.
   */
  static plan(scene) {
    if (!this.needsRebind(scene)) return null;
    const source = BeamStore.getAll(scene), seen = new Set(), ids = new Set(), ordinals = new Map();
    const bindings = new Map(), emitters = new Map(), byNewId = new Map();
    for (const beam of source) {
      if (typeof beam.id !== "string" || !beam.id || seen.has(beam.id)) throw new Error("Scene copy contains an invalid or duplicate beam ID.");
      if (typeof beam.originTokenUuid !== "string") throw new Error("Scene copy contains an invalid emitter UUID.");
      seen.add(beam.id);
      if (beam.originTokenUuid.startsWith(`Scene.${scene.id}.Token.`)) {
        const token = this.#emitter(scene, beam.originTokenUuid);
        ids.add(beam.id);
        if (!ordinals.has(token.uuid)) ordinals.set(token.uuid, new Set());
        ordinals.get(token.uuid).add(beam.ordinal);
      }
    }
    const definitions = source.map(beam => {
      const token = this.#emitter(scene, beam.originTokenUuid);
      emitters.set(token.uuid, token);
      let next = beam;
      if (token.uuid !== beam.originTokenUuid) {
        const used = ordinals.get(token.uuid) ?? new Set();
        let ordinal = Number.isInteger(beam.ordinal) && beam.ordinal >= 0 ? beam.ordinal : 0;
        while (used.has(ordinal) || ids.has(BeamStore.buildBeamId(token.uuid, ordinal))) ordinal++;
        used.add(ordinal); ordinals.set(token.uuid, used);
        next = { ...beam, id: BeamStore.buildBeamId(token.uuid, ordinal), originTokenUuid: token.uuid, ordinal };
      }
      ids.add(next.id); byNewId.set(next.id, next); bindings.set(beam.id, next);
      return next;
    });
    const emitterUuids = new Map(source.map((beam, index) => [beam.originTokenUuid, definitions[index].originTokenUuid]));
    const remapFilter = config => config?.emitterTokenUuids ? { ...config,
      emitterTokenUuids: config.emitterTokenUuids.map(uuid => emitterUuids.get(uuid) ?? uuid)
    } : config;
    const walls = [];
    for (const wall of scene.walls) {
      const config = wall.getFlag(MODULE_ID, "mirror");
      const mapped = remapFilter(config);
      if (JSON.stringify(mapped) !== JSON.stringify(config)) walls.push({ _id: wall.id,
        [`flags.${MODULE_ID}.mirror.emitterTokenUuids`]: mapped.emitterTokenUuids });
    }
    const reactions = BeamTokenReactionStore.getAll(scene).map(entry => {
      const token = this.#emitter(scene, entry.tokenUuid);
      emitters.set(token.uuid, token);
      return { tokenUuid: token.uuid, config: BeamTokenReactionStore.normalize(remapFilter(entry.config)) };
    });
    if (new Set(reactions.map(entry => entry.tokenUuid)).size !== reactions.length) throw new Error("Scene copy has duplicate receiver bindings.");
    const regions = [];
    for (const region of scene.regions) {
      const flag = region.getFlag(MODULE_ID, "region");
      if (!flag?.beamId) continue;
      // A previous attempt may have updated Regions before its Scene flag write
      // failed. Accept both identities so retrying the rebind remains harmless.
      const beam = bindings.get(flag.beamId) ?? byNewId.get(flag.beamId);
      if (!beam) continue;
      regions.push({ _id: region.id, shapes: [], [`flags.${MODULE_ID}.region`]: {
        ...foundry.utils.deepClone(flag), beamId: beam.id, originTokenUuid: beam.originTokenUuid, ordinal: beam.ordinal
      } });
    }
    return { definitions, regions, walls, reactions, emitters: [...emitters.values()] };
  }

  /** Rewrite only module-owned Region identity/area; native copied behavior Documents keep their configuration. */
  static async applyRegions(scene, plan) {
    if (plan.regions.length) await scene.updateEmbeddedDocuments("Region", plan.regions);
    if (plan.walls.length) await scene.updateEmbeddedDocuments("Wall", plan.walls);
  }

  /** Resolve an exact copied source marker, or an unchanged embedded ID with no conflicting source marker. */
  static #emitter(scene, sourceUuid) {
    const match = /^Scene\.([^.]+)\.Token\.([^.]+)$/.exec(sourceUuid ?? "");
    if (!match) throw new Error("Scene copy contains an invalid emitter UUID.");
    if (match[1] === scene.id) {
      const local = scene.tokens.get(match[2]);
      if (local?.uuid === sourceUuid) return local;
      throw new Error("Scene copy emitter is missing: " + sourceUuid);
    }
    const candidates = [...scene.tokens].filter(token => token.getFlag(MODULE_ID, "beam")?.emitterUuid === sourceUuid);
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) throw new Error("Scene copy has ambiguous emitter markers: " + sourceUuid);
    const retained = scene.tokens.get(match[2]), hint = retained?.getFlag(MODULE_ID, "beam")?.emitterUuid;
    if (retained && (!hint || hint === sourceUuid || hint === retained.uuid)) return retained;
    throw new Error("Scene copy cannot match emitter: " + sourceUuid);
  }
}
