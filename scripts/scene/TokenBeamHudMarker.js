/**
 * Derived HUD marker on the Token. Only counts and the emitter's own UUID are stored here;
 * full definitions remain in the Scene store and are not rewritten during motion.
 */
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";
import { BeamStore } from "./BeamStore.js";
import { BeamSceneCopies } from "./BeamSceneCopies.js";
import { BeamTokenReactionStore } from "./BeamTokenReactionStore.js";

/**
 * Synchronizes the lightweight token HUD marker from the scene-backed beam list.
 *
 * Token flags never own beam configuration. They only answer the HUD question:
 * "does this token have beams, and how many?" Receiver-only Tokens also keep
 * their own UUID here so native copies can find trusted Scene settings.
 */
export class TokenBeamHudMarker {
  /**
   * Synchronizes the lightweight token beam summary flag from scene-backed beam ownership.
   */
  static async sync(tokenDocument, scene = canvas?.scene) {
    if (!tokenDocument || !scene) return;

    const beamCount = BeamStore.getForToken(scene, tokenDocument.uuid).length;
    const current = tokenDocument.getFlag(MODULE_ID, "beam");
    const hasReceiver = BeamTokenReactionStore.has(scene, tokenDocument.uuid);

    try {
      if (beamCount > 0 || hasReceiver) {
        // A copied Token inherits this UUID, which still identifies its source.
        // Configuration stays on the Scene; this is only a small identity hint.
        if (current?.hasBeams === (beamCount > 0) && current.beamCount === beamCount
          && current.emitterUuid === tokenDocument.uuid) return;
        await tokenDocument.setFlag(MODULE_ID, "beam", {
          hasBeams: beamCount > 0,
          beamCount,
          emitterUuid: tokenDocument.uuid
        });
      } else if (current) {
        await tokenDocument.unsetFlag(MODULE_ID, "beam");
      }
    } catch (err) {
      logger.warn("Failed to synchronize token beam HUD flag", {
        tokenUuid: tokenDocument.uuid,
        error: err.message
      });
    }
  }

  /** Repair lightweight identities on available Scenes without changing beam definitions or Token pose. */
  static async syncScene(scene) {
    if (!scene || !game.user.isGM || !game.users.activeGM?.isSelf) return;
    if (BeamSceneCopies.needsRebind(scene)) return;
    const emitters = new Set(BeamStore.getAll(scene).map(beam => beam.originTokenUuid));
    for (const entry of BeamTokenReactionStore.getAll(scene)) emitters.add(entry.tokenUuid);
    for (const token of scene.tokens) {
      if (emitters.has(token.uuid) || token.getFlag(MODULE_ID, "beam")) await this.sync(token, scene);
    }
  }
}
