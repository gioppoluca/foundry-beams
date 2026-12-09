/** V14 turn-start automation using core Combat state and the existing emitter API. */
import { MODULE_ID } from "../utils/constants.js";
import { BeamStore } from "../scene/BeamStore.js";
import { logger } from "../utils/logger.js";

import { findBeamTarget } from "../geometry/BeamTargeting.js";

const RUNS_KEY = "turnAutomationRuns";

/** Read bounded token-local options; an unconfigured emitter does nothing. */
export function getTurnAutomation(tokenDocument) {
  const config = tokenDocument?.getFlag(MODULE_ID, "turnAutomation") ?? {};
  const degrees = Number(config.degrees);
  const disposition = Number(config.disposition ?? 1);
  const targetBeamOrdinal = config.targetBeamOrdinal == null ? null : Number(config.targetBeamOrdinal);
  return {
    enabled: config.enabled === true,
    action: config.action === undefined ? "rotate" : ["rotate", "target"].includes(config.action) ? config.action : "none",
    degrees: Number.isFinite(degrees) && degrees > 0 && degrees <= 360 ? degrees : 15,
    direction: ["clockwise", "counterclockwise", "random"].includes(config.direction) ? config.direction : "clockwise",
    disposition: [-2, -1, 0, 1].includes(disposition) ? disposition : 1,
    targetBeamOrdinal: Number.isInteger(targetBeamOrdinal) && targetBeamOrdinal >= 0 ? targetBeamOrdinal : null
  };
}

export class BeamTurnAutomation {
  static #queues = new Map();

  /** Core notifies every client after a turn update; only the active GM executes. */
  static onTurnChange(combat, prior, current) {
    if (!this.#canRun(combat) || !current?.combatantId || current.turn === null || current.round < 1) return;
    const previousRound = prior?.round ?? 0, previousTurn = prior?.turn ?? -1;
    const forward = current.round > previousRound
      || (current.round === previousRound && current.turn > previousTurn);
    if (!forward || (current.round === previousRound && current.combatantId === prior?.combatantId)) return;
    const { combatantId, round } = current;
    return this.#enqueue(combat, async () => {
      if (!this.#canRun(combat) || combat.round < round) return;
      const token = combat.combatants.get(combatantId)?.token;
      if (!token || token.parent.tokens.get(token.id) !== token
        || !BeamStore.hasForToken(token.parent, token.uuid)) return;
      const config = getTurnAutomation(token);
      if (!config.enabled || !["rotate", "target"].includes(config.action)) return;
      const runs = combat.getFlag(MODULE_ID, RUNS_KEY) ?? [];
      if (runs.some(run => run.combatantId === combatantId && run.round >= round)) return;
      // Claim before the relative command: duplicate hooks, rewinds and GM reloads
      // must not apply the same turn twice. Failed commands are not auto-retried.
      await combat.setFlag(MODULE_ID, RUNS_KEY, [
        ...runs.filter(run => run.combatantId !== combatantId), { combatantId, round }
      ]);
      if (!this.#canRun(combat) || combat.round < round
        || token.parent.tokens.get(token.id) !== token) return;
      if (config.action === "target") {
        const target = findBeamTarget(token, config);
        if (target) await game.modules.get(MODULE_ID).api.rotateEmitterTo(token, target.rotation, { scene: token.parent });
        return;
      }
      const direction = config.direction === "random"
        ? (Math.random() < 0.5 ? -1 : 1) : config.direction === "counterclockwise" ? -1 : 1;
      await game.modules.get(MODULE_ID).api.rotateEmitterBy(token, direction * config.degrees, { scene: token.parent });
    });
  }

  /** Resetting an encounter to round zero starts a fresh automation history. */
  static onCombatUpdate(combat, changes) {
    if (changes.round !== 0 || !this.#canRun(combat)) return;
    return this.#enqueue(combat, async () => {
      if (this.#canRun(combat) && combat.getFlag(MODULE_ID, RUNS_KEY)) await combat.unsetFlag(MODULE_ID, RUNS_KEY);
    });
  }

  static #canRun(combat) {
    return Boolean(game.user.isGM && game.users.activeGM?.isSelf && game.combats.get(combat.id) === combat);
  }

  /** Serialize claims per encounter; keep failures from blocking later turns. */
  static #enqueue(combat, operation) {
    const job = (this.#queues.get(combat.id) ?? Promise.resolve()).then(operation).catch(error => {
      logger.error("Beam turn automation failed", { combatId: combat.id, error: error.message });
      ui.notifications?.error(game.i18n.localize("foundry-beams.Automation.Failed") + ": " + error.message);
    });
    this.#queues.set(combat.id, job);
    void job.then(() => { if (this.#queues.get(combat.id) === job) this.#queues.delete(combat.id); });
    return job;
  }
}
