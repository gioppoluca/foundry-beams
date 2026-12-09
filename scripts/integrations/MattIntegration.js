/**
 * MATT 14.01 action adapter. Stable action IDs match the original module, while
 * all mutations use the current Scene-backed service and its active-GM writer.
 * MATT owns selector resolution and Tile execution; this file owns neither a
 * second socket protocol nor beam geometry, rendering or persistence.
 */
import { BeamService } from "../core/BeamService.js";
import { BeamStore } from "../scene/BeamStore.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

const MATT_ID = "monks-active-tiles";
const actions = [
  { id: "beam-rotate-of", label: "RotateBy", operation: "rotateEmitter", angle: "rotateof", relative: true },
  { id: "beam-rotate-to", label: "RotateTo", operation: "rotateEmitter", angle: "rotateto" },
  { id: "beam-toggle", label: "Toggle", operation: "tokenActive" },
  { id: "beam-activate", label: "Activate", operation: "tokenActive", active: true },
  { id: "beam-deactivate", label: "Deactivate", operation: "tokenActive", active: false }
];

export class MattIntegration {
  static #registered = new WeakSet();

  /** Register synchronously during setupTileActions; ready also covers a previously initialized MATT instance. */
  static register(matt = game.MonksActiveTiles) {
    const module = game.modules.get(MATT_ID);
    if (!module?.active || !matt) return false;
    if (this.#registered.has(matt)) return true;
    const version = String(module.version ?? "");
    if (!/^14\.\d+(?:\.\d+)?$/.test(version) || Number(version.split(".")[1]) < 1) {
      logger.warn("MATT beam actions require the V14 release, version 14.01 or later", { version });
      return false;
    }
    for (const method of ["registerTileGroup", "registerTileAction", "getEntities", "entityName"]) {
      if (typeof matt[method] !== "function") {
        logger.warn("MATT action API is unavailable", { method, version });
        return false;
      }
    }
    if (matt.registerTileGroup(MODULE_ID, localize("GroupName")) !== true) {
      logger.warn("MATT beam action group could not be registered");
      return false;
    }
    for (const spec of actions) {
      if (matt.registerTileAction(MODULE_ID, spec.id, this.#definition(matt, spec)) !== true) {
        logger.warn("MATT beam action could not be registered", { action: spec.id });
        return false;
      }
    }
    this.#registered.add(matt);
    logger.info("MATT beam actions registered", { version, count: actions.length });
    return true;
  }

  /** Build the public 14.01 action contract without importing MATT classes or depending on global Token aliases. */
  static #definition(matt, spec) {
    const ctrls = [{
      id: "entity", name: localize("Entity"), type: "select", subtype: "entity",
      options: { show: ["token", "within", "players", "previous", "controlled", "tagger"] },
      restrict: isToken, required: true, defaultType: "tokens", placeholder: localize("EntityHint")
    }];
    if (spec.angle) ctrls.push({ id: spec.angle, name: localize("Degrees"), type: "number",
      min: spec.relative ? -360 : 0, max: 360, step: 1, defvalue: 0 });
    return {
      name: localize(spec.label), group: MODULE_ID, requiresGM: true, batch: false, ctrls,
      /** MATT awaits each operation after flushing its own batch; BeamService owns authoritative writes. */
      fn: async args => this.#execute(matt, spec, args),
      /** Summarize configured selectors through MATT without requiring a placed Token object. */
      content: async (trigger, action) => {
        const name = await matt.entityName(action?.data?.entity, "tokens");
        const details = spec.angle ? ` <span class="details-style">${escapeHtml(action?.data?.[spec.angle] ?? 0)}°</span>` : "";
        // MATT decorates some labels with icons. Keep their text and escape it,
        // so a Token or tag name cannot become executable summary markup.
        return `<span class="action-style">${escapeHtml(trigger?.name ?? localize(spec.label))}</span> `
          + `<span class="entity-style">${escapeHtml(String(name ?? "").replace(/<[^>]*>/g, ""))}</span>${details}`;
      }
    };
  }

  /** Resolve/deduplicate live emitters, then apply the original Token-wide operation to all their beams. */
  static async #execute(matt, spec, args = {}) {
    if (!game.user.isGM) throw new Error("MATT beam actions must execute on a GM client.");
    const data = {};
    if (spec.angle) {
      const raw = args.action?.data?.[spec.angle] ?? 0;
      if (!(["number", "string"].includes(typeof raw)) || (typeof raw === "string" && !raw.trim()) || !Number.isFinite(Number(raw))) {
        throw new Error("MATT beam rotation must be a finite number of degrees.");
      }
      data.rotation = Number(raw);
      data.relative = Boolean(spec.relative);
    } else if (spec.active !== undefined) data.active = spec.active;

    const selected = await matt.getEntities(args, "tokens");
    if (!Array.isArray(selected)) throw new Error("MATT did not return a Token selection.");
    const emitters = new Map();
    for (const entity of selected) {
      const token = entity?.document ?? entity;
      if (!isToken(token) || token.parent.tokens?.get(token.id) !== token) continue;
      if (!BeamStore.hasForToken(token.parent, token.uuid)) continue;
      emitters.set(token.uuid, token);
    }
    if (!emitters.size) {
      logger.warn("MATT beam action matched no configured emitters", { action: spec.id, selected: selected.length });
      return;
    }
    for (const token of emitters.values()) await BeamService.controlEmitter(token, spec.operation, data);
    // No result object is returned: MATT keeps its previous tokens/value data
    // available to the next action, as it did with the original integration.
  }
}

/** Accept either V14 Token placeables or TokenDocuments, including MATT's drag/drop and Tagger results. */
function isToken(entity) {
  const document = entity?.document ?? entity;
  return document?.documentName === "Token" && document.parent?.documentName === "Scene";
}

/** Resolve the integration's labels through the module language file. */
function localize(key) {
  return game.i18n.localize(`${MODULE_ID}.MATT.${key}`);
}

/** Escape summary text instead of allowing configured names or values to inject markup. */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}
