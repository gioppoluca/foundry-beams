/**
 * Active-GM execution of Scene-backed beam operations.
 *
 * The command queue encloses authoritative reads and writes, not rendering.
 * Relative HUD operations are calculated here against current definitions, so
 * two clients never submit stale copies of a beam's complete material or HUD.
 */
import { BeamStore } from "../scene/BeamStore.js";
import { TokenBeamSource } from "../scene/TokenBeamSource.js";
import { TokenBeamHudMarker } from "../scene/TokenBeamHudMarker.js";
import { BeamRegionManager } from "../scene/BeamRegionManager.js";
import { BeamSceneCopies } from "../scene/BeamSceneCopies.js";
import { BeamTokenReactionStore } from "../scene/BeamTokenReactionStore.js";
import { validateBeamAudio } from "../audio/BeamAudioSettings.js";
import { BeamRuntimeManager } from "./BeamRuntimeManager.js";
import { BeamPermissions } from "./BeamPermissions.js";
import { BeamStyleRegistry } from "../rendering/BeamStyleRegistry.js";
import { logger } from "../utils/logger.js";

export class BeamCommands {
  static #queues = new Map();

  /** Validate data before a remote caller serializes it, so functions are rejected instead of silently dropped. */
  static validate(command) {
    validateData(command);
  }

  /** Resolve an explicit Scene document/ID or the viewed Scene, including on a GM without its canvas open. */
  static scene(reference = canvas?.scene) {
    const id = typeof reference === "string" ? reference : reference?.id;
    const scene = game.scenes?.get(id) ?? (canvas?.scene?.id === id ? canvas.scene : null);
    if (!scene) throw new Error("The beam Scene is not available.");
    return scene;
  }

  /** Resolve a Token object, TokenDocument, UUID or Scene-local ID and reject cross-Scene references. */
  static async token(reference, scene = null) {
    let document = reference?.document ?? (typeof reference === "object" ? reference : null);
    if (!document && typeof reference === "string") {
      const match = /^Scene\.([^.]+)\.Token\.([^.]+)$/.exec(reference);
      const owningScene = match ? game.scenes?.get(match[1]) ?? (canvas?.scene?.id === match[1] ? canvas.scene : null) : scene ?? canvas.scene;
      document = match ? owningScene?.tokens.get(match[2]) : !reference.includes(".") ? owningScene?.tokens.get(reference) : null;
      if (!document && reference.includes(".")) document = await foundry.utils.fromUuid(reference);
    }
    if (!document?.uuid || !document.parent?.tokens || document.parent.tokens.get(document.id) !== document) {
      throw new Error("A live Scene Token is required.");
    }
    if (scene && document.parent.id !== scene.id) throw new Error("The Token belongs to another Scene.");
    return document;
  }

  /** Validate and serialize one operation on the elected writer, then reconcile graphics outside the write queue. */
  static async execute(command, requester = game.user) {
    this.#assertWriter();
    validateData(command);
    const scene = this.scene(command.sceneId);
    const previous = this.#queues.get(scene.id) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      this.#assertWriter(); // GM authority may change while a request waits.
      const outcome = await this.#apply(scene, command, requester);
      for (const token of outcome.markers ?? []) await TokenBeamHudMarker.sync(token, scene);
      return outcome.value;
    });
    this.#queues.set(scene.id, task);
    let value;
    try { value = await task; }
    finally { if (this.#queues.get(scene.id) === task) this.#queues.delete(scene.id); }
    if (command.refresh !== false) {
      try {
        if (command.op === "tokenReaction") await BeamRuntimeManager.refreshTokenContacts(scene);
        else await BeamRuntimeManager.refreshFromScene(scene, { force: true });
      }
      catch (error) {
        // The Document write succeeded. A redraw failure must not tell callers
        // that a relative command failed and encourage an accidental second step.
        logger.error("Beam command saved but local reconciliation failed", { sceneId: scene.id, error: error.message });
      }
    }
    return foundry.utils.deepClone(value);
  }

  /** Refuse writes on players and secondary GMs; transport routing must select the same writer for everyone. */
  static #assertWriter() {
    if (!game.user.isGM || !game.users.activeGM?.isSelf) throw new Error("Beam commands must execute on the active GM.");
  }

  /** Dispatch a closed operation vocabulary; no remote function names or arbitrary Document updates are accepted. */
  static async #apply(scene, command, user) {
    const { op } = command;
    if (op === "tokenReaction") {
      requireGM(user);
      const token = await this.token(command.tokenUuid, scene);
      return { value: await BeamTokenReactionStore.set(scene, token.uuid, command.config), markers: [token] };
    }
    if (op === "rebindScene") return this.#rebindScene(scene, user);
    if (op === "copyEmitter") return this.#copyEmitter(scene, command, user);
    if (["create", "update", "delete", "clear", "removeEmitter"].includes(op)) return this.#configure(scene, command, user);
    if (["tokenEnabled", "tokenActive", "tokenColor", "rotateEmitter", "tokenHud", "tokenStyle"].includes(op)) {
      return this.#emitter(scene, command, user);
    }
    const beam = requiredBeam(scene, command.beamId);
    const token = await this.token(beam.originTokenUuid, scene);
    let patch;
    if (["toggle", "enabled", "active", "toggleActive", "power"].includes(op)) {
      BeamPermissions.assertControl(beam, token, user, "toggle");
      if (["enabled", "active"].includes(op) && typeof command[op] !== "boolean") throw new Error(op + " must be a boolean.");
      if (op === "power") {
        // The player power button can restart a disabled emitter definition.
        // Original enable/activate APIs below still keep their separate states.
        patch = beam.enabled !== false && beam.active !== false ? { active: false } : { enabled: true, active: true };
      } else if (op === "active" || op === "toggleActive") patch = { active: op === "toggleActive" ? beam.active === false : command.active };
      else patch = { enabled: op === "toggle" ? beam.enabled === false : command.enabled };
    } else if (op === "nextColor" || op === "color") {
      BeamPermissions.assertControl(beam, token, user, "color");
      const colors = palette(beam);
      const step = ((Number(beam.hud?.hudColorStep ?? 0) + 1) % colors.length);
      patch = colorPatch(beam, op === "nextColor" ? colors[step] : command.colorHex, token, user);
      if (op === "nextColor") patch.hud = { hudColorStep: step };
    } else if (["stepRotation", "rotateBy", "rotateTo", "angleOffset"].includes(op)) {
      BeamPermissions.assertControl(beam, token, user, "rotation");
      const steps = rotationSteps(beam), increment = 360 / steps;
      const current = Number(beam.angleOffset ?? 0);
      let angle;
      if (op === "stepRotation") angle = steps > 1 ? current + increment : current;
      else {
        const degrees = finite(command.degrees, "Angle");
        angle = op === "rotateBy" ? current + degrees : op === "rotateTo"
          ? degrees - Number(token.toObject().rotation) : degrees;
        assertPuzzleAngle(beam, token, user, angle);
      }
      patch = { angleOffset: normalizeAngle(angle), hud: { hudRotationStep: op === "stepRotation"
        ? (Number(beam.hud?.hudRotationStep ?? 0) + 1) % steps : 0 } };
    } else if (op === "style") {
      requireGM(user);
      patch = { style: { type: styleId(command.styleType) } };
    } else throw new Error("Unknown beam operation: " + op);
    return { value: await BeamStore.update(scene, beam.id, patch) };
  }

  /**
   * Rebind copied Scene data in the writer queue, retaining native copied behavior
   * Documents. Regions are linked first; the final flag write releases the local
   * pending guard for every client. Validate the whole plan before the first write.
   */
  static async #rebindScene(scene, user) {
    requireGM(user);
    const plan = BeamSceneCopies.plan(scene);
    if (!plan) return { value: BeamStore.getAll(scene) };
    for (const beam of plan.definitions) validateDefinition(beam, true);
    await BeamSceneCopies.applyRegions(scene, plan);
    await BeamTokenReactionStore.replaceAll(scene, plan.reactions);
    await BeamStore.replaceAll(scene, plan.definitions);
    return { value: plan.definitions, markers: plan.emitters };
  }

  /**
   * Copy an emitter once inside the same Scene command queue as edits and deletion.
   * The native creation adapter checks the creator before requesting this GM-only
   * operation. Source definitions are validated before the first destination write.
   */
  static async #copyEmitter(scene, command, user) {
    requireGM(user);
    const source = await this.token(command.sourceTokenUuid);
    const target = await this.token(command.tokenUuid, scene);
    if (source.uuid === target.uuid) throw new Error("A beam copy requires a different Token.");
    const existing = BeamStore.getForToken(scene, target.uuid);
    const definitions = BeamStore.getForToken(source.parent, source.uuid)
      .sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0));
    for (const beam of definitions) validateDefinition(beam, true);
    // Copy only settings read from the trusted source Scene. The Token marker
    // identifies that source; it never carries executable automation targets.
    const reaction = BeamTokenReactionStore.has(source.parent, source.uuid)
      ? BeamTokenReactionStore.get(source.parent, source.uuid) : null;
    if (reaction && !BeamTokenReactionStore.has(scene, target.uuid)) await BeamTokenReactionStore.set(scene, target.uuid, reaction);
    if (existing.length) return { value: existing, markers: [target] };
    if (!definitions.length) return { value: [], markers: [target] };
    const tokenSource = TokenBeamSource.fromTokenDocument(target);
    const copied = await BeamStore.copyForTokenSource(tokenSource, definitions, scene);
    if (copied.created) {
      for (const [index, beam] of copied.beams.entries()) {
        try {
          await BeamRegionManager.copyConfiguration({ sourceScene: source.parent, sourceBeam: definitions[index],
            scene, beam, tokenSource });
        } catch (error) {
          // Definitions have already committed and may be visible to other clients.
          // Report the partial Region failure; never retry the whole copy blindly.
          logger.error("Beam copied but Region configuration could not be copied", { beamId: beam.id, error: error.message });
          ui.notifications?.warn("Beam copied, but its Region behaviors could not be copied. Check the new emitter's Region.");
        }
      }
    }
    return { value: copied.beams, markers: [target] };
  }

  /** Keep beam construction, geometry/material configuration and destructive operations GM-only. */
  static async #configure(scene, command, user) {
    requireGM(user);
    if (command.op === "create") {
      const token = await this.token(command.tokenUuid, scene), data = command.data ?? {};
      validateDefinition(data, true);
      if (data.id) {
        const existing = BeamStore.get(scene, data.id);
        if (existing && existing.originTokenUuid !== token.uuid) throw new Error("The beam ID belongs to another emitter.");
      }
      return { value: await BeamStore.createForTokenSource(TokenBeamSource.fromTokenDocument(token), data, scene), markers: [token] };
    }
    if (command.op === "update") {
      const beam = requiredBeam(scene, command.beamId), patch = command.patch ?? {};
      validateDefinition(patch, false);
      // Replacement is a GM configuration operation, not a deletion directive
      // hidden in the material data. Validate the exact result we will persist.
      if (command.replaceStyleConfig !== undefined && typeof command.replaceStyleConfig !== "boolean") {
        throw new Error("replaceStyleConfig must be a boolean.");
      }
      const options = { replaceStyleConfig: command.replaceStyleConfig === true };
      validateDefinition(BeamStore.mergeDefinition(beam, patch, options), true);
      return { value: await BeamStore.update(scene, beam.id, patch, options) };
    }
    if (command.op === "delete") {
      const beam = BeamStore.get(scene, command.beamId);
      const token = beam ? tokenForBeam(scene, beam) : null;
      return { value: await BeamStore.delete(scene, command.beamId), markers: token ? [token] : [] };
    }
    const beams = BeamStore.getAll(scene);
    const targets = command.op === "removeEmitter" ? beams.filter(beam => beam.originTokenUuid === command.tokenUuid) : beams;
    const markers = [...new Set(targets.map(beam => tokenForBeam(scene, beam)).filter(Boolean))];
    if (command.op === "clear") await BeamStore.clear(scene);
    else await BeamStore.deleteForToken(scene, command.tokenUuid);
    if (command.op === "removeEmitter" && scene.tokens.get(command.tokenUuid?.split(".Token.").at(-1))?.uuid !== command.tokenUuid) {
      await BeamTokenReactionStore.remove(scene, command.tokenUuid);
    }
    return { value: command.op === "clear" ? undefined : targets.length, markers };
  }

  /** Apply token-oriented macro operations to every beam, validating the entire group before its first write. */
  static async #emitter(scene, command, user) {
    const token = await this.token(command.tokenUuid, scene);
    const beams = BeamStore.getForToken(scene, token.uuid);
    if (!beams.length) throw new Error("This emitter has no configured beams.");
    const patches = [];
    let rotation;
    if (command.op === "rotateEmitter" || (command.op === "tokenHud" && command.rotation !== undefined)) {
      for (const beam of beams) BeamPermissions.assertControl(beam, token, user, "rotation");
      const current = Number(token.toObject().rotation);
      rotation = normalizeAngle((command.relative ? current : 0) + finite(command.rotation, "Rotation"));
      // Moving an emitter changes every beam. Public puzzle access to one beam
      // must not grant arbitrary heading changes to another beam on that Token.
      for (const beam of beams) assertPuzzleAngle(beam, token, user, Number(beam.angleOffset ?? 0) + rotation - current);
    }
    for (const beam of beams) {
      let patch = {};
      if (command.op === "tokenEnabled") {
        BeamPermissions.assertControl(beam, token, user, "toggle");
        const enabled = command.enabled ?? !beams.some(value => value.enabled !== false);
        if (typeof enabled !== "boolean") throw new Error("Enabled must be a boolean.");
        patch.enabled = enabled;
      }
      if (command.op === "tokenActive") {
        BeamPermissions.assertControl(beam, token, user, "toggle");
        const active = command.active ?? !beams.some(value => value.active !== false);
        if (typeof active !== "boolean") throw new Error("Active must be a boolean.");
        patch.active = active;
      }
      if (command.op === "tokenColor" || (command.op === "tokenHud" && command.colorHex !== undefined)) {
        BeamPermissions.assertControl(beam, token, user, "color");
        patch = colorPatch(beam, command.colorHex, token, user);
      }
      if (command.op === "tokenStyle") { requireGM(user); patch.style = { type: styleId(command.styleType) }; }
      if (command.op === "tokenHud") {
        const hud = {};
        if (command.hudColorStep !== undefined) {
          BeamPermissions.assertControl(beam, token, user, "color");
          hud.hudColorStep = index(command.hudColorStep, palette(beam).length, "Color step");
          if (!user.isGM && !BeamPermissions.owns(token, user) && command.colorHex !== undefined
            && hex(command.colorHex) !== palette(beam)[hud.hudColorStep]) throw new Error("Color and palette step do not match.");
        }
        if (command.hudRotationStep !== undefined) {
          BeamPermissions.assertControl(beam, token, user, "rotation");
          hud.hudRotationStep = index(command.hudRotationStep, rotationSteps(beam), "Rotation step");
        }
        if (Object.keys(hud).length) patch.hud = { ...patch.hud, ...hud };
      }
      if (Object.keys(patch).length) patches.push({ id: beam.id, patch });
    }
    if (patches.length) await BeamStore.updateMany(scene, patches);
    if (rotation !== undefined) await token.update({ rotation });
    return { value: command.op === "rotateEmitter" ? rotation : BeamStore.getForToken(scene, token.uuid) };
  }
}

/** Require explicit GM configuration rights independently of operational Token ownership. */
function requireGM(user) {
  if (!user.isGM) throw new Error("Only a GM can configure or delete beam definitions.");
}

/** Find a definition in the requested Scene without accepting an arbitrary client-supplied source object. */
function requiredBeam(scene, id) {
  const beam = BeamStore.get(scene, id);
  if (!beam) throw new Error("Unknown beam: " + id);
  return beam;
}

/** Resolve only a matching live emitter for derived HUD marker maintenance. */
function tokenForBeam(scene, beam) {
  const token = scene.tokens.get(beam.originTokenUuid?.split(".Token.").at(-1));
  return token?.uuid === beam.originTokenUuid ? token : null;
}

/** Keep all queued command inputs JSON-like and reject dangerous merge keys or non-finite numbers. */
function validateData(value, depth = 0) {
  if (depth > 30) throw new Error("Beam data is too deeply nested.");
  if (value === null || value === undefined || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (Array.isArray(value)) { for (const item of value) validateData(item, depth + 1); return; }
  if (typeof value !== "object" || Object.prototype.toString.call(value) !== "[object Object]") throw new Error("Beam data must be JSON-compatible.");
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "prototype", "constructor"].includes(key)) throw new Error("Invalid beam data key.");
    validateData(item, depth + 1);
  }
}

/** Validate the persistent schema while keeping material configuration extensible for registered styles. */
function validateDefinition(data, creating) {
  if (!data || Array.isArray(data) || typeof data !== "object") throw new Error("Beam configuration must be an object.");
  const allowed = new Set(["angleOffset", "maxDistance", "maxBounces", "beamOffset", "beamWidth", "hasRegion", "elevationOffset", "enabled", "active", "style", "hud", "audio", "metadata"]);
  if (creating) for (const key of ["id", "ordinal", "originTokenUuid"]) allowed.add(key);
  for (const key of Object.keys(data)) if (!allowed.has(key)) throw new Error("Unsupported or immutable beam field: " + key);
  if (data.id !== undefined && (typeof data.id !== "string" || !data.id)) throw new Error("Beam ID must be a non-empty string.");
  if (data.ordinal !== undefined && (!Number.isInteger(data.ordinal) || data.ordinal < 0)) throw new Error("Beam ordinal must be a non-negative integer.");
  for (const key of ["style", "hud", "metadata"]) {
    if (data[key] !== undefined && (!data[key] || typeof data[key] !== "object" || Array.isArray(data[key]))) throw new Error(key + " must be an object.");
  }
  if (data.style?.config !== undefined && (!data.style.config || typeof data.style.config !== "object" || Array.isArray(data.style.config))) throw new Error("Style config must be an object.");
  if (data.style?.config?.detailColorHex !== undefined && data.style.config.detailColorHex !== null) hex(data.style.config.detailColorHex);
  for (const key of ["angleOffset", "maxDistance", "maxBounces", "beamOffset", "beamWidth", "elevationOffset"]) {
    if (data[key] !== undefined) finite(data[key], key);
  }
  for (const key of ["maxDistance", "beamWidth"]) if (data[key] !== undefined && data[key] <= 0) throw new Error(key + " must be positive.");
  if (data.beamOffset !== undefined && data.beamOffset < 0) throw new Error("Beam offset cannot be negative.");
  if (data.maxBounces !== undefined && (!Number.isInteger(data.maxBounces) || data.maxBounces < 0 || data.maxBounces > 100)) throw new Error("Max bounces must be an integer from 0 to 100.");
  for (const key of ["enabled", "active", "hasRegion"]) if (data[key] !== undefined && typeof data[key] !== "boolean") throw new Error(key + " must be a boolean.");
  if (data.style?.type !== undefined) styleId(data.style.type);
  validateBeamAudio(data.audio, creating);
  if (data.hud?.playerControl !== undefined && !["owners", "everyone", "none"].includes(data.hud.playerControl)) throw new Error("Unknown player control policy.");
  if (data.hud?.colors !== undefined && (!Array.isArray(data.hud.colors) || !data.hud.colors.length)) throw new Error("The HUD palette must contain at least one color.");
  for (const color of data.hud?.colors ?? []) hex(color);
  if (data.hud?.hudRotationSteps !== undefined) index(data.hud.hudRotationSteps - 1, 360, "Rotation steps");
  if (data.hud?.controlHudMode !== undefined) index(data.hud.controlHudMode, 4, "HUD mode");
}

/** Return a registered material ID, preserving explicit errors for unknown graphics implementations. */
function styleId(value) {
  if (typeof value !== "string" || !value) throw new Error("A registered beam style ID is required.");
  BeamStyleRegistry.get(value);
  return value;
}

/** Accept only a finite numeric angle or geometry value, rather than coercing malformed remote input. */
function finite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(label + " must be a finite number.");
  return value;
}

/** Validate a zero-based index before it can alter a configured dial state. */
function index(value, length, label) {
  if (!Number.isInteger(value) || value < 0 || value >= length) throw new Error(label + " is outside its configured range.");
  return value;
}

/** Normalize a CSS RGB color while rejecting arbitrary strings sent through the command endpoint. */
function hex(value) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Color must be #RRGGBB.");
  return value.toLowerCase();
}

/** Read the current configured palette, using the same default as the Scene store. */
function palette(beam) {
  return (beam.hud?.colors?.length ? beam.hud.colors : ["#ffffff"]).map(hex);
}

/** Read the current step count without allowing a malformed divisor into angle arithmetic. */
function rotationSteps(beam) {
  const steps = beam.hud?.hudRotationSteps ?? 12;
  index(steps - 1, 360, "Rotation steps");
  return steps;
}

/** Build a small tint patch; public puzzle users may choose only a configured palette entry. */
function colorPatch(beam, color, token, user) {
  color = hex(color);
  const position = palette(beam).indexOf(color);
  if (!user.isGM && !BeamPermissions.owns(token, user) && position < 0) throw new Error("Choose a color from this beam's configured palette.");
  return { style: { config: { colorHex: color, baseLine: { color: Number.parseInt(color.slice(1), 16) } } },
    metadata: { colorHex: color }, ...(position >= 0 ? { hud: { hudColorStep: position } } : {}) };
}

/** Keep non-owner puzzle rotation on the configured step lattice, anchored to the current offset. */
function assertPuzzleAngle(beam, token, user, angle) {
  if (user.isGM || BeamPermissions.owns(token, user)) return;
  const step = 360 / rotationSteps(beam);
  const delta = (angle - Number(beam.angleOffset ?? 0)) / step;
  if (Math.abs(delta - Math.round(delta)) > 1e-7) throw new Error("Use this beam's configured rotation steps.");
}

/** Use a stable Foundry heading in [0, 360) for both absolute and relative operations. */
function normalizeAngle(angle) {
  return ((angle % 360) + 360) % 360;
}
