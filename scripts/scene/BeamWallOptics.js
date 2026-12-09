/** Fixed-angle optical transmission shares the existing module-owned wall flags. */
import { MODULE_ID } from "../utils/constants.js";

export function isTransparentBeamWall(wall) {
  return Number(wall?.sight) === CONST.EDGE_SENSE_TYPES.NONE
    && Number(wall?.light) === CONST.EDGE_SENSE_TYPES.NONE;
}

/** Re-check native restrictions at runtime: later native wall edits can invalidate transmission. */
export function wallDeflection(wall) {
  const config = wall?.getFlag?.(MODULE_ID, "mirror");
  if (!config?.isDeflector || config.isMirror || !isTransparentBeamWall(wall)
    || (wall.door && wall.ds === CONST.WALL_DOOR_STATES.OPEN)) return null;
  const angle = Number(config.deflectionAngle ?? 30);
  return Number.isFinite(angle) && Math.abs(angle) <= 180 ? angle : null;
}

/** Configure a live embedded Wall by UUID. Native Document updates broadcast to all clients. */
export async function configureWallDeflection(uuid, config = {}) {
  if (!game.user?.isGM) throw new Error("Only a GM can configure wall deflection.");
  if (typeof uuid !== "string" || !uuid.trim()) throw new Error("A Wall UUID is required.");
  if (!config || typeof config !== "object" || Array.isArray(config)
    || Object.keys(config).some(key => !["enabled", "angle"].includes(key))) {
    throw new Error("Wall deflection accepts only enabled and angle.");
  }
  if (config.enabled !== undefined && typeof config.enabled !== "boolean") {
    throw new Error("enabled must be a boolean.");
  }
  if (config.angle !== undefined && (typeof config.angle !== "number"
    || !Number.isFinite(config.angle) || Math.abs(config.angle) > 180)) {
    throw new Error("angle must be a finite number between -180 and 180 degrees.");
  }
  const wall = await fromUuid(uuid);
  if (wall?.documentName !== "Wall" || wall.parent?.documentName !== "Scene"
    || wall.parent.walls?.get(wall.id) !== wall) throw new Error("UUID must identify a live Scene Wall.");
  const current = wall.getFlag(MODULE_ID, "mirror") ?? {};
  const enabled = config.enabled ?? Boolean(current.isDeflector);
  if (enabled && (!isTransparentBeamWall(wall) || current.isMirror)) {
    throw new Error("Deflection requires Sight and Light set to None and mirror disabled.");
  }
  const updates = {};
  if (config.enabled !== undefined) updates[`flags.${MODULE_ID}.mirror.isDeflector`] = config.enabled;
  if (config.angle !== undefined) updates[`flags.${MODULE_ID}.mirror.deflectionAngle`] = config.angle;
  if (Object.keys(updates).length) await wall.update(updates);
  const saved = wall.getFlag(MODULE_ID, "mirror") ?? {};
  return { uuid: wall.uuid, enabled: Boolean(saved.isDeflector), angle: saved.deflectionAngle ?? 30 };
}
