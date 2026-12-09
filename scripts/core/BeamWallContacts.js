/**
 * Logical wall contacts for one beam on one client.
 *
 * A contact is a (beam ID, wall ID) pair, even if several reflected segments hit
 * that wall. Only committed paths reach this class. Observer visibility, particle
 * animation and renderer teardown must never create gameplay transitions.
 */
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

export class BeamWallContacts {
  /** Start with no known contacts; the manager decides whether the first path is a restoration. */
  constructor() {
    this.contacts = new Map();
    this.context = null;
    this.revision = 0;
    this.tokenDocument = null;
  }

  /**
   * Commit a new contact set before notifying listeners. Exits precede entries;
   * revisiting the same wall or forcing a redraw produces neither event.
   * `notify: false` seeds a restored Scene without replaying its automations.
   */
  update({ scene, beam, tokenSource, path, notify = true }) {
    const previous = this.contacts;
    const next = this.#collect(scene, path);
    this.contacts = next;
    this.context = { scene, beam: copy(beam), tokenSource: copy(tokenSource) };
    this.tokenDocument = scene.tokens.get(tokenSource.id) ?? this.tokenDocument;
    const revision = ++this.revision;
    if (!notify) return;

    const transitions = [];
    for (const [wallId, contact] of previous) {
      if (!next.has(wallId)) transitions.push(["exit", contact]);
    }
    for (const [wallId, contact] of next) {
      if (!previous.has(wallId)) transitions.push(["enter", contact]);
    }
    this.#publish(transitions, "path-changed", revision);
  }

  /**
   * End all contacts for a logical removal, such as disabling or deleting a beam.
   * Clearing first makes repeated cleanup and reentrant listeners harmless.
   */
  release(reason) {
    const transitions = [...this.contacts.values()].map(contact => ["exit", contact]);
    this.contacts.clear();
    this.#publish(transitions, reason, ++this.revision);
  }

  /** Discard local history silently when the canvas is unloaded or the runtime is destroyed. */
  forget() {
    ++this.revision;
    this.contacts.clear();
    this.context = null;
    this.tokenDocument = null;
  }

  /** Resolve collision metadata to WallDocuments and retain the latest settings for a later exit. */
  #collect(scene, path) {
    const contacts = new Map();
    for (const collision of path.collisions ?? []) {
      const wallId = collision.wallId;
      const wall = wallId ? scene.walls?.get(wallId) : null;
      if (!wall) continue; // Scene boundaries are collisions, but are not reactive walls.
      let contact = contacts.get(wallId);
      if (!contact) {
        contact = { wall, wallId, mirrorData: copy(wall.getFlag(MODULE_ID, "mirror") ?? {}), collisions: [] };
        contacts.set(wallId, contact);
      }
      contact.collisions.push(copy(collision));
    }
    return contacts;
  }

  /**
   * Publish local hooks for every wall, including non-reactive ones. Frozen data
   * snapshots cannot alter the stored beam or redirect another listener's reaction.
   * Live Document references remain available for normal Foundry operations.
   */
  #publish(transitions, reason, revision) {
    if (!this.context) return;
    const { scene, beam, tokenSource } = this.context;
    const tokenDocument = scene.tokens.get(tokenSource.id) ?? this.tokenDocument ?? null;
    this.tokenDocument = tokenDocument; // Retain the emitter reference for its deletion exit.
    for (const [phase, contact] of transitions) {
      if (revision !== this.revision) break;
      const payload = Object.freeze({
        type: `${MODULE_ID}.wall-${phase}`, phase, reason,
        scene, sceneId: scene.id,
        beamId: beam.id, originTokenUuid: beam.originTokenUuid,
        beam: freeze(copy(beam)), tokenSource: freeze(copy(tokenSource)),
        tokenDocument, token: tokenDocument?.object ?? null,
        wall: contact.wall, wallId: contact.wallId,
        mirrorData: freeze(copy(contact.mirrorData)), collisions: freeze(copy(contact.collisions))
      });
      try { Hooks.callAll(payload.type, payload); }
      catch (error) {
        logger.error("Beam wall hook failed", { type: payload.type, beamId: beam.id, wallId: contact.wallId, error: error.message });
      }
    }
  }
}

/** Copy only persisted data and geometry; live Documents are never passed to deepClone. */
function copy(value) {
  return foundry.utils.deepClone(value);
}

/** Freeze an acyclic data snapshot recursively while leaving the module's source objects untouched. */
function freeze(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}
