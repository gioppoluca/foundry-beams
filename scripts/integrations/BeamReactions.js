/**
 * Execute reactive-wall and reactive-Token targets on the active GM only.
 *
 * This queue is independent of the runtime refresh queue: a macro may await a
 * beam or wall update without blocking the refresh that published its event.
 * Hooks remain local; no graphical state or commands are broadcast here.
 */
import { receiverAcceptsEmitter } from "../scene/BeamReceiverFilter.js";
import { logger } from "../utils/logger.js";

export class BeamReactions {
  static #queue = Promise.resolve();
  static #generation = 0;

  /**
   * Capture the configured target synchronously and schedule it without delaying
   * the calling hook. A rejected target is reported and does not stop later jobs.
   */
  static enqueue(event) {
    if (!this.#canRun(event)) return Promise.resolve();
    const entering = event.phase === "enter";
    if (event.phase !== "enter" && event.phase !== "exit") return Promise.resolve();
    const settings = event.reactionData ?? event.mirrorData;
    if (!(entering ? settings?.isReactive : settings?.isReactiveExit)) return Promise.resolve();
    if (!receiverAcceptsEmitter(settings, event.originTokenUuid)) return Promise.resolve();
    const target = String(entering ? settings.macro ?? "" : settings.macroExit ?? "").trim();
    if (!target) return Promise.resolve();

    const generation = this.#generation;
    const job = this.#queue.then(async () => {
      if (generation !== this.#generation || !this.#canRun(event)) return;
      const document = await this.#resolveTarget(target);
      if (generation !== this.#generation || !this.#canRun(event)) return;
      await this.#execute(document, event);
    }).catch(error => {
      if (generation !== this.#generation || !this.#canRun(event)) return;
      const receiver = event.targetTokenUuid ? `Token ${event.targetTokenId}` : `wall ${event.wallId}`;
      logger.error("Reactive beam action failed", {
        beamId: event.beamId, wallId: event.wallId, targetTokenUuid: event.targetTokenUuid, phase: event.phase, target, error: error.message
      });
      ui.notifications?.warn(`Foundry Beams: ${receiver} (${event.phase}) — ${error.message}`);
    });
    this.#queue = job;
    return job;
  }

  /** Drain queued jobs and their follow-up jobs; never call this from a reaction macro awaiting its own completion. */
  static async whenIdle() {
    let pending;
    do {
      pending = this.#queue;
      await pending;
    } while (pending !== this.#queue);
  }

  /** Cancel jobs that have not started when the canvas is unloaded; running user code cannot be cancelled. */
  static reset() {
    ++this.#generation;
    this.#queue = Promise.resolve();
  }

  /** Require both GM authority and the event's source Scene to still be viewed by this client. */
  static #canRun(event) {
    return Boolean(game.user.isGM && game.users.activeGM?.isSelf
      && canvas.ready && event?.sceneId === canvas.scene?.id);
  }

  /** Resolve Macro/Tile UUIDs asynchronously, or look up an exact world Macro name. */
  static async #resolveTarget(reference) {
    let document, resolutionError;
    if (/^(?:Macro|Scene|Compendium)\./.test(reference)) {
      try { document = await foundry.utils.fromUuid(reference); }
      catch (error) { resolutionError = error; }
    }
    // An exact Macro name may itself contain a UUID-like prefix. A valid UUID
    // takes precedence; failed resolution must not make such names unusable.
    document ??= game.macros.getName(reference);
    if (!document) throw resolutionError ?? new Error(`Reaction target not found: ${reference}`);
    return document;
  }

  /**
   * Run a Macro with the contact payload in `event`, or trigger a MATT Tile at
   * the established Beam-<emitter name>-enter/exit landing. Token receivers are
   * the Macro/MATT triggering Token; wall reactions retain the emitter scope.
   * Deleted references remain in the event, not the MATT token list.
   */
  static async #execute(document, event) {
    if (document.documentName === "Macro") {
      if (document.canExecute === false) throw new Error(`Macro cannot be executed: ${document.name}`);
      const tokenDocument = event.targetTokenDocument ?? event.tokenDocument;
      const token = event.targetTokenDocument ? event.targetToken : event.token;
      await document.execute({ token, actor: tokenDocument?.actor ?? null, event });
      return;
    }
    if (document.documentName === "Tile") {
      if (!game.modules.get("monks-active-tiles")?.active || typeof document.trigger !== "function") {
        throw new Error("Monk's Active Tile Triggers is required for Tile reaction targets.");
      }
      const tokenDocument = event.targetTokenDocument ?? event.tokenDocument;
      const liveToken = tokenDocument && event.scene.tokens.get(tokenDocument.id) === tokenDocument;
      await document.trigger({
        tokens: liveToken ? [tokenDocument] : [], method: "trigger",
        options: { landing: `Beam-${event.tokenSource.name}-${event.phase}` }
      });
      return;
    }
    throw new Error(`Reaction target must be a Macro or Tile, received ${document.documentName ?? "unknown"}.`);
  }
}
