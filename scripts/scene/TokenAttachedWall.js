/** Native V14 walls owned by tokens. Only the active GM writes derived Walls. */
import { MODULE_ID } from "../utils/constants.js";
import { TokenBeamSource } from "./TokenBeamSource.js";
import { logger } from "../utils/logger.js";

const KEY = "attachedWall";
const queues = new Map();

export class TokenAttachedWall {
  static get(token) {
    return { enabled: false, type: "solid", angle: 30, rotationOffset: 0, ...token.getFlag(MODULE_ID, KEY) };
  }

  static normalize(data) {
    const angle = Number(data.angle);
    const rotationOffset = Number(data.rotationOffset ?? 0);
    if (!Number.isFinite(rotationOffset)) throw new Error("Wall rotation offset must be a finite number.");
    if (!["solid", "mirror", "lens"].includes(data.type) || !Number.isFinite(angle) || Math.abs(angle) > 180) {
      throw new Error("Invalid attached wall type or deflection angle (-180 to 180).");
    }
    return { enabled: Boolean(data.enabled), type: data.type, angle, rotationOffset };
  }

  static async configure(token, config) {
    if (!game.user.isGM) throw new Error("Only a GM can configure attached walls.");
    await token.setFlag(MODULE_ID, KEY, this.normalize(config));
    await this.sync(token.parent);
  }

  /** Serialize writes per Scene and read the latest committed poses inside the queue. */
  static sync(scene) {
    if (!scene?.tokens || !game.users.activeGM?.isSelf) return Promise.resolve();
    const previous = queues.get(scene.id) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => this.reconcile(scene));
    queues.set(scene.id, next);
    return next.finally(() => { if (queues.get(scene.id) === next) queues.delete(scene.id); });
  }

  static data(token) {
    const config = this.get(token);
    const pose = TokenBeamSource.fromTokenDocument(token);
    const half = pose.width * pose.gridSize / 2;
    const radians = (pose.rotation + config.rotationOffset) * Math.PI / 180;
    const dx = Math.cos(radians) * half, dy = Math.sin(radians) * half;
    const senses = CONST.EDGE_SENSE_TYPES;
    const lens = config.type === "lens";
    return {
      c: [pose.center.x - dx, pose.center.y - dy, pose.center.x + dx, pose.center.y + dy].map(Math.round),
      levels: pose.levelId ? [pose.levelId] : [],
      move: CONST.WALL_MOVEMENT_TYPES.NORMAL,
      sight: lens ? senses.NONE : senses.LIMITED,
      light: lens ? senses.NONE : senses.LIMITED,
      sound: senses.NORMAL, dir: 0, door: 0, ds: 0,
      flags: { [MODULE_ID]: {
        [KEY]: { tokenId: token.id, type: config.type },
        mirror: { isMirror: config.type === "mirror", isDeflector: lens, deflectionAngle: config.angle }
      } }
    };
  }

  static async reconcile(scene) {
    if (!game.users.activeGM?.isSelf) return;
    const walls = scene.walls.filter(wall => wall.getFlag(MODULE_ID, KEY)?.tokenId);
    const retained = new Set(), creates = [], updates = [];
    for (const token of scene.tokens) {
      if (!this.get(token).enabled) continue;
      const data = this.data(token);
      const wall = walls.find(w => w.getFlag(MODULE_ID, KEY).tokenId === token.id);
      if (!wall) { creates.push(data); continue; }
      retained.add(wall.id);
      const source = wall.toObject();
      const update = { _id: wall.id };
      for (const [key, value] of Object.entries(data)) {
        if (key === "flags") continue;
        if (JSON.stringify(source[key]) !== JSON.stringify(value)) update[key] = value;
      }
      for (const [key, value] of Object.entries(data.flags[MODULE_ID])) {
        for (const [field, expected] of Object.entries(value)) {
          if (wall.getFlag(MODULE_ID, key)?.[field] !== expected) update[`flags.${MODULE_ID}.${key}.${field}`] = expected;
        }
      }
      if (Object.keys(update).length > 1) updates.push(update);
    }
    const deletes = walls.filter(wall => !retained.has(wall.id)).map(wall => wall.id);
    if (deletes.length) await scene.deleteEmbeddedDocuments("Wall", deletes);
    if (updates.length) await scene.updateEmbeddedDocuments("Wall", updates);
    if (creates.length) await scene.createEmbeddedDocuments("Wall", creates);
  }

  /** Keep native collision handling, excluding only the moving token's own wall.
   * V14 exposes the movement polygon configuration and edge-inclusion extension points.
   * The marker belongs to this one collision query; no shared wall/edge is mutated.
   */
  static registerMovementCollisionFilter() {
    const tokenPrototype = CONFIG.Token.objectClass.prototype;
    const backendPrototype = CONFIG.Canvas.polygonBackends.move.prototype;
    const getConfiguration = tokenPrototype._getMovementCollisionTestConfiguration;
    const testEdge = backendPrototype._testEdgeInclusion;
    if (typeof getConfiguration !== "function" || typeof testEdge !== "function") {
      logger.error("Attached wall movement filtering requires the V14 movement collision extension points.");
      return;
    }
    tokenPrototype._getMovementCollisionTestConfiguration = function (...args) {
      const config = getConfiguration.apply(this, args);
      if (!TokenAttachedWall.get(this.document).enabled) return config;
      return { ...config, foundryBeamsMovingToken: this.document.uuid };
    };
    backendPrototype._testEdgeInclusion = function (edge, ...args) {
      const movingToken = this.config.foundryBeamsMovingToken;
      if (movingToken && edge.type === "wall") {
        const wall = edge.object?.document ?? edge.object;
        const tokenId = wall?.getFlag?.(MODULE_ID, KEY)?.tokenId;
        if (tokenId && movingToken === `${wall.parent?.uuid}.Token.${tokenId}`) return false;
      }
      return testEdge.call(this, edge, ...args);
    };
  }

  static registerHooks() {
    Hooks.once("setup", () => this.registerMovementCollisionFilter());
    const sync = scene => this.sync(scene).catch(error => logger.error("Attached wall synchronization failed", error));
    Hooks.on("canvasReady", () => sync(canvas.scene));
    Hooks.once("ready", () => { for (const scene of game.scenes) sync(scene); });
    Hooks.on("updateUser", (_user, changes) => {
      if ("active" in changes) for (const scene of game.scenes) sync(scene);
    });
    const hasWall = token => this.get(token).enabled || token.parent?.walls.some(wall =>
      wall.getFlag(MODULE_ID, KEY)?.tokenId === token.id);
    Hooks.on("createToken", token => { if (this.get(token).enabled) sync(token.parent); });
    Hooks.on("deleteToken", token => { if (hasWall(token)) sync(token.parent); });
    Hooks.on("updateToken", (token, changes) => {
      if (!hasWall(token)) return;
      const keys = Object.keys(foundry.utils.flattenObject(changes));
      if (keys.some(key => ["x", "y", "rotation", "width", "height", "elevation", "level", "shape"].includes(key)
        || key.startsWith(`flags.${MODULE_ID}.${KEY}`) || key === `flags.${MODULE_ID}.-=${KEY}`)) sync(token.parent);
    });
    // Copied Scene tokens retain their configuration; rebuild derived walls after ID allocation.
    Hooks.on("preCreateScene", scene => {
      const walls = scene.toObject().walls ?? [];
      const filtered = walls.filter(wall => !wall.flags?.[MODULE_ID]?.[KEY]?.tokenId);
      if (filtered.length !== walls.length) scene.updateSource({ walls: filtered });
    });
    Hooks.on("createScene", scene => sync(scene));
    Hooks.on("updateScene", (scene, changes) => { if (changes.grid) sync(scene); });
  }
}
