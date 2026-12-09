/** Logical Token footprints against finite beam strips. No renderer, wall query or Region is created. */
import { buildSegmentRectangle } from "./BeamPathCalculator.js";
import { segmentPlanes, dotDifference } from "./BeamContactGeometry.js";
import { DEFAULT_BEAM_WIDTH } from "../utils/constants.js";

const EPSILON = 1e-8;

/** Read committed dimensions once; native grid outlines are fitted to the public pixel footprint. */
export function tokenHitFootprint(document) {
  const source = document.toObject(), { x, y, width, height, shape } = source;
  const size = document.getSize({ width, height });
  const raw = document.getGridSpacePolygon({ width, height, shape });
  let points;
  if (raw?.length >= 3) {
    // Grid-space outlines have no world position. Normalizing their own bounds
    // avoids assuming a particular grid's intrinsic coordinate scale or origin.
    const box = bounds(raw);
    if (box.right - box.left <= 0 || box.bottom - box.top <= 0) throw new Error("Invalid Token grid footprint.");
    points = raw.map(point => ({ x: x + (point.x - box.left) * size.width / (box.right - box.left),
      y: y + (point.y - box.top) * size.height / (box.bottom - box.top) }));
  } else {
    // Gridless Tokens have no grid-space polygon. Their logical base is the
    // document-sized rectangle, independent of transparent or scaled artwork.
    points = [{ x, y }, { x: x + size.width, y }, { x: x + size.width, y: y + size.height }, { x, y: y + size.height }];
  }
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) throw new Error("Invalid Token position or size.");
  const bottom = Number(source.elevation), depth = Math.max(0, Number(source.depth ?? 0));
  const top = bottom + depth * Number(document.parent.grid.distance ?? 1);
  return { document, uuid: document.uuid, id: document.id, name: source.name ?? document.name,
    levelId: levelId(source.level), bottom, top, points, polygon: polygon(points), bounds: bounds(points) };
}

/** Prepare each true-width segment once per beam; clip wall-side spill using the same planes as sprites. */
export function prepareTokenHitBeam(path, beam, source) {
  const width = Number(beam.beamWidth ?? DEFAULT_BEAM_WIDTH);
  const segments = [];
  if (Number.isFinite(width) && width > 0) for (const segment of path?.segments ?? []) {
    if (!(segment.length > 0)) continue;
    let points = buildSegmentRectangle(segment.start, segment.end, segment.normal, width);
    for (const plane of segmentPlanes(path, segment)) points = clipToPlane(points, plane);
    if (points.length < 3) continue;
    segments.push({ index: segment.index, points, polygon: polygon(points), bounds: bounds(points) });
  }
  return { emitterUuid: beam.originTokenUuid, levelId: source.levelId,
    elevation: Number(source.elevation) + Number(beam.elevationOffset ?? 0), segments };
}

/** Return all contacted segment indices, counting a Token once even when reflected legs overlap it. */
export function testTokenBeamHit(footprint, prepared) {
  if (footprint.uuid === prepared.emitterUuid || footprint.levelId !== prepared.levelId
    || prepared.elevation < footprint.bottom - EPSILON || prepared.elevation > footprint.top + EPSILON) return [];
  return prepared.segments.filter(segment => overlaps(footprint, segment)).map(segment => segment.index);
}

/** Compare real polygons after a cheap bounds rejection; Foundry supplies the finite-edge predicate. */
function overlaps(a, b) {
  if (a.bounds.right < b.bounds.left || a.bounds.left > b.bounds.right
    || a.bounds.bottom < b.bounds.top || a.bounds.top > b.bounds.bottom) return false;
  if (a.points.some(point => b.polygon.contains(point.x, point.y))
    || b.points.some(point => a.polygon.contains(point.x, point.y))) return true;
  for (let i = 0; i < a.points.length; i++) for (let j = 0; j < b.points.length; j++) {
    if (foundry.utils.lineSegmentIntersects(a.points[i], a.points[(i + 1) % a.points.length],
      b.points[j], b.points[(j + 1) % b.points.length])) return true;
  }
  return false;
}

/** Clip a convex beam rectangle to the allowed incident side of an existing contact plane. */
function clipToPlane(points, { point, normal }) {
  if (!points.length) return points;
  const result = [];
  let previous = points.at(-1), before = dotDifference(previous, point, normal);
  for (const current of points) {
    const after = dotDifference(current, point, normal);
    if ((before >= 0) !== (after >= 0)) {
      const ratio = before / (before - after);
      result.push({ x: previous.x + (current.x - previous.x) * ratio, y: previous.y + (current.y - previous.y) * ratio });
    }
    if (after >= 0) result.push({ x: current.x, y: current.y });
    previous = current; before = after;
  }
  return result;
}

/** Keep geometry data lightweight; a PIXI Polygon allocates no canvas/GPU resources. */
function polygon(points) {
  return new PIXI.Polygon(points.flatMap(point => [point.x, point.y]));
}

/** Derive a broad-phase rectangle without changing the native point array. */
function bounds(points) {
  return { left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)) };
}

/** Normalize the committed Level representation, never the observer's visible-Level set. */
function levelId(value) {
  return typeof value === "string" ? value : value?.id ?? null;
}
