/**
 * Native Token copy lifecycle. Only a source UUID crosses the Token boundary;
 * definitions, receiver settings and Region behavior data are read and copied by the active GM.
 * No renderer, Actor prototype, socket broadcast or name-based lookup is involved.
 */
import { BeamStore } from "./BeamStore.js";
import { BeamTokenReactionStore } from "./BeamTokenReactionStore.js";
import { BeamSceneCopies } from "./BeamSceneCopies.js";
import { TokenBeamHudMarker } from "./TokenBeamHudMarker.js";
import { BeamCommands } from "../core/BeamCommands.js";
import { BeamService } from "../core/BeamService.js";
import { BeamPermissions } from "../core/BeamPermissions.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

export class BeamTokenCopies {
  /** Seed missing identity hints once on available world Scenes, skipping markers already in sync. */
  static async prepareWorld() {
    if (!game.user.isGM || !game.users.activeGM?.isSelf) return;
    for (const scene of game.scenes) await TokenBeamHudMarker.syncScene(scene);
  }

  /**
   * Annotate Foundry's paste create data with the corresponding source UUID.
   * Cut/paste updates the existing Token and must never allocate another beam.
   * The public V14 hook supplies parallel source-object and create-data arrays.
   */
  static preparePaste(objects, data, { cut = false } = {}) {
    if (cut || !Array.isArray(objects) || !Array.isArray(data)) return;
    for (const [index, value] of data.entries()) {
      const source = objects[index]?.document;
      if (!source?.parent?.tokens || !value) continue;
      const count = BeamStore.getForToken(source.parent, source.uuid).length;
      if (!count && !BeamTokenReactionStore.has(source.parent, source.uuid)) continue;
      value.flags ??= {};
      value.flags[MODULE_ID] ??= {};
      value.flags[MODULE_ID].beam = { hasBeams: count > 0, beamCount: count, emitterUuid: source.uuid };
    }
  }

  /**
   * Recognize direct Token-data duplication that retains the source _id.
   * Normal data copies carry the identity marker instead, even if _id was removed.
   * updateSource changes only the pending Document on the initiating client.
   */
  static prepareCreate(document, data) {
    if (!document.parent?.tokens || document.getFlag(MODULE_ID, "beam")?.emitterUuid) return;
    if (BeamSceneCopies.needsRebind(document.parent)) return;
    const source = document.parent.tokens.get(data?._id);
    if (!source) return;
    const count = BeamStore.getForToken(source.parent, source.uuid).length;
    if (count || BeamTokenReactionStore.has(source.parent, source.uuid)) document.updateSource({ [`flags.${MODULE_ID}.beam`]: {
      hasBeams: count > 0, beamCount: count, emitterUuid: source.uuid
    } });
  }

  /**
   * Process a server-accepted creation only on the active GM. The native userId
   * identifies its creator; a copied UUID alone grants no configuration rights.
   * Players must be able to update both source and destination Tokens. Public
   * puzzle controls do not grant permission to duplicate an unowned emitter.
   */
  static async created(document, _options, userId) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf || !document.parent?.tokens) return;
    // A copied Scene already contains its definitions and embedded Regions.
    // Its Scene-level rebind owns those children; copying them again would add duplicates.
    if (BeamSceneCopies.needsRebind(document.parent)) return;
    const sourceUuid = document.getFlag(MODULE_ID, "beam")?.emitterUuid;
    if (!sourceUuid || sourceUuid === document.uuid) {
      await TokenBeamHudMarker.sync(document, document.parent);
      return;
    }
    try {
      const source = await BeamCommands.token(sourceUuid);
      const creator = game.users.get(userId);
      if (!creator || (!creator.isGM
        && (!BeamPermissions.owns(source, creator) || !BeamPermissions.owns(document, creator)))) {
        throw new Error("The Token creator cannot copy this beam emitter.");
      }
      await BeamService.copyTokenBeams(source, document);
    } catch (error) {
      logger.warn("Token created without copied beams", { tokenUuid: document.uuid, sourceUuid, error: error.message });
      ui.notifications?.warn("Token created, but its beams could not be copied: " + error.message);
      await TokenBeamHudMarker.sync(document, document.parent);
    }
  }
}
