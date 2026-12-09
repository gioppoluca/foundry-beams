/** Direct targeting on the emitter's native V14 Level; effects belong to Regions. */
import { DEFAULT_BEAM_MAX_DISTANCE } from "../utils/constants.js";
import { TokenBeamSource } from "../scene/TokenBeamSource.js";
import { BeamStore } from "../scene/BeamStore.js";
import { isBeamLineBlocked } from "./BeamPathCalculator.js";

/** Find the nearest eligible center and the Token heading that aims the selected beam at it. */
export function findBeamTarget(emitter, config) {
  const scene = emitter.parent, beams = BeamStore.getForToken(scene, emitter.uuid);
  const beam = beams.find(value => value.ordinal === config.targetBeamOrdinal)
    ?? (config.targetBeamOrdinal == null && beams.length === 1 ? beams[0] : null);
  if (!beam) return null;
  const source = TokenBeamSource.fromTokenDocument(emitter);
  const level = scene.levels.get(source.levelId);
  if (!level) return null; // Never fall back to the observer's viewed Level.
  if (!CONFIG.Canvas.polygonBackends.move?.testCollision) throw new Error("Beam targeting requires the native wall collision backend.");
  const elevation = source.elevation + Number(beam.elevationOffset ?? 0);
  const origin = { ...source.center, elevation };
  const offset = Math.max(0, Number(beam.beamOffset ?? 0));
  const range = offset + Number(beam.maxDistance ?? DEFAULT_BEAM_MAX_DISTANCE);
  const candidates = [];
  for (const token of scene.tokens.values()) {
    if (token === emitter) continue;
    const data = token.toObject();
    if (Number(data.disposition) !== config.disposition) continue;
    const target = TokenBeamSource.fromTokenDocument(token);
    if (target.levelId !== source.levelId) continue;
    const bottom = target.elevation;
    const top = bottom + Math.max(0, Number(data.depth ?? 0)) * Number(scene.grid.distance ?? 1);
    if (elevation < bottom - 1e-8 || elevation > top + 1e-8) continue;
    const dx = target.center.x - origin.x, dy = target.center.y - origin.y;
    const distance = Math.hypot(dx, dy);
    if (!(distance > 0) || distance < offset || distance > range) continue;
    candidates.push({ token, point: { ...target.center, elevation }, distance, dx, dy });
  }
  candidates.sort((a, b) => a.distance - b.distance || a.token.id.localeCompare(b.token.id));
  for (const candidate of candidates) {
    if (isBeamLineBlocked(origin, candidate.point, level)) continue;
    // Ray heading = native Token rotation + 90 + this beam's relative offset.
    const rotation = ((Math.atan2(candidate.dy, candidate.dx) * 180 / Math.PI - 90
      - Number(beam.angleOffset ?? 0)) % 360 + 360) % 360;
    return { token: candidate.token, beamId: beam.id, rotation, distance: candidate.distance };
  }
  return null;
}
