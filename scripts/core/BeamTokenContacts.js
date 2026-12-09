/** Scene-local Token contact history. Rendering eligibility never controls gameplay hits. */
import { tokenHitFootprint, prepareTokenHitBeam, testTokenBeamHit } from "../geometry/BeamTokenHitTest.js";
import { BeamTokenReactionStore, DEFAULT_TOKEN_REACTION } from "../scene/BeamTokenReactionStore.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

export class BeamTokenContacts {
  /** Keep only current contacts; this is neither persisted state nor an event replay log. */
  constructor() {
    this.contacts = new Map();
    this.sceneId = null;
    this.revision = 0;
  }

  /** Reconcile all committed paths atomically so receiver counts describe the complete resulting state. */
  update(scene, runtimes, { notify = true } = {}) {
    const footprints = [...scene.tokens].map(document => tokenHitFootprint(document));
    const settings = new Map(BeamTokenReactionStore.getAll(scene).map(entry => [entry.tokenUuid, entry.config]));
    const next = new Map();
    for (const runtime of runtimes) {
      if (runtime.destroyed || !runtime.path) continue;
      const { beam, tokenSource, path } = runtime;
      const prepared = prepareTokenHitBeam(path, beam, tokenSource);
      const data = { scene, beam: snapshot(beam), tokenSource: snapshot(tokenSource),
        tokenDocument: scene.tokens.get(tokenSource.id) ?? null };
      for (const footprint of footprints) {
        const segmentIndices = testTokenBeamHit(footprint, prepared);
        if (!segmentIndices.length) continue;
        const target = footprint.document;
        next.set(beam.id + "\0" + target.uuid, { ...data, targetTokenDocument: target,
          targetSource: snapshot({ uuid: target.uuid, id: target.id, name: footprint.name, levelId: footprint.levelId,
            elevation: footprint.bottom, topElevation: footprint.top, bounds: footprint.bounds }),
          reactionData: snapshot(settings.get(target.uuid) ?? DEFAULT_TOKEN_REACTION),
          segmentIndices: snapshot(segmentIndices) });
      }
    }
    this.sceneId = scene.id;
    this.#commit(next, "path-changed", notify);
  }

  /** Release one beam immediately for a logical disable/delete, retaining context for its exits. */
  releaseBeam(beamId, reason) {
    this.#commit(new Map([...this.contacts].filter(([_key, contact]) => contact.beam.id !== beamId)), reason, true);
  }

  /** A deleted receiver leaves every incoming contact, including when it emits no beam itself. */
  removeToken(document) {
    if (document.parent?.id !== this.sceneId) return;
    this.#commit(new Map([...this.contacts].filter(([_key, contact]) => contact.targetTokenDocument.uuid !== document.uuid)), "receiver-deleted", true);
  }

  /** Return detached local hit data. A different/unrestored Scene is explicitly unevaluated, not a miss. */
  forToken(document) {
    const evaluated = Boolean(canvas?.ready && canvas.scene?.id === this.sceneId && document.parent?.id === this.sceneId);
    const hits = evaluated ? [...this.contacts.values()].filter(contact => contact.targetTokenDocument.uuid === document.uuid)
      .map(contact => ({ beamId: contact.beam.id, originTokenUuid: contact.beam.originTokenUuid,
        beam: foundry.utils.deepClone(contact.beam), segmentIndices: [...contact.segmentIndices] })) : [];
    return { sceneId: document.parent?.id ?? null, tokenUuid: document.uuid, evaluated,
      hit: evaluated ? hits.length > 0 : null, count: evaluated ? hits.length : null,
      beamIds: hits.map(hit => hit.beamId), hits };
  }

  /** Scene teardown discards history silently; a browser refresh must not replay puzzle automations. */
  forget() {
    ++this.revision;
    this.contacts.clear();
    this.sceneId = null;
  }

  /** Publish exits before entries only after replacing the full map, making reentrant queries coherent. */
  #commit(next, reason, notify) {
    const previous = this.contacts;
    this.contacts = next;
    const revision = ++this.revision;
    if (!notify) return;
    const transitions = [];
    for (const [key, contact] of previous) if (!next.has(key)) transitions.push(["exit", contact]);
    for (const [key, contact] of next) if (!previous.has(key)) transitions.push(["enter", contact]);
    for (const [phase, contact] of transitions) {
      if (revision !== this.revision) break;
      const target = contact.targetTokenDocument;
      const state = this.forToken(target);
      const event = Object.freeze({ type: `${MODULE_ID}.token-${phase}`, phase, reason,
        scene: contact.scene, sceneId: contact.scene.id, beamId: contact.beam.id,
        originTokenUuid: contact.beam.originTokenUuid, beam: contact.beam, tokenSource: contact.tokenSource,
        tokenDocument: contact.tokenDocument, token: contact.tokenDocument?.object ?? null,
        targetTokenDocument: target, targetToken: target.object ?? null, targetTokenId: target.id,
        targetTokenUuid: target.uuid, targetSource: contact.targetSource, reactionData: contact.reactionData,
        segmentIndices: contact.segmentIndices, incomingCount: state.count, incomingBeamIds: snapshot(state.beamIds) });
      try { Hooks.callAll(event.type, event); }
      catch (error) { logger.error("Beam Token hook failed", { type: event.type, beamId: event.beamId,
        targetTokenUuid: target.uuid, error: error.message }); }
    }
  }
}

/** Freeze a detached data snapshot; live Documents are deliberately kept outside this helper. */
function snapshot(value) {
  const result = foundry.utils.deepClone(value);
  freeze(result);
  return result;
}

/** Recursively protect acyclic persisted data and geometry without freezing module-owned source objects. */
function freeze(value) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}
