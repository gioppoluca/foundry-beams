// scripts/geometry/BeamPathCalculator.js

/**
 * Beam path calculation pipeline. A token source and beam definition become an origin ray, then collisions are collected, mirror walls may reflect the direction, and the final point list is converted into drawable beam segments.
 */

import { DEFAULT_BEAM_REGION_MIN_WIDTH, DEFAULT_BEAM_WIDTH, MODULE_ID } from "../utils/constants.js";
import { wallDeflection } from "../scene/BeamWallOptics.js";
import { logger } from "../utils/logger.js";

/**
 * Calculates a beam path from a token-origin ray.
 *
 * Primary output is points.
 * Segments, normals, rectangles, and collision metadata are derived from those points.
 */
export class BeamPathCalculator {
  /**
   * Calculates a beam path directly from an origin point and angle.
   */
  static calculate({
    origin,
    angle,
    maxDistance = 3000,
    beamOffset = 0,
    beamWidth = DEFAULT_BEAM_WIDTH,
    maxBounces = 0,
    level,
    debug = false
  } = {}) {
    if (!origin) {
      throw new Error("BeamPathCalculator.calculate requires an origin.");
    }

    const directionRad = degreesToRadians(angle ?? 0);

    return computeBeamPathFromRay({
      origin,
      initialDirectionRad: directionRad,
      maxDistance,
      beamOffset,
      beamWidth,
      maxBounces,
      moduleId: MODULE_ID,
      level,
      debug
    });
  }

  /**
   * Calculates a beam path using a token snapshot plus one scene-backed beam definition.
   */
  static fromTokenSource(tokenSource, beamData = {}) {
    if (!tokenSource?.center) {
      throw new Error("BeamPathCalculator.fromTokenSource requires token source data with center.");
    }

    const origin = {
      x: Number(tokenSource.center.x),
      y: Number(tokenSource.center.y),
      elevation: Number(tokenSource.elevation) + Number(beamData.elevationOffset ?? 0)
    };

    const angle = Number(tokenSource.beamAngle) + Number(beamData.angleOffset ?? 0);

    return this.calculate({
      origin,
      angle,
      maxDistance: beamData.maxDistance ?? 3000,
      beamOffset: beamData.beamOffset ?? 0,
      beamWidth: getBeamWidth(beamData),
      maxBounces: beamData.maxBounces ?? 0,
      level: canvas.scene.levels.get(tokenSource.levelId),
      debug: beamData.debug ?? false
    });
  }

}

/**
 * Reads the canonical logical beam width used by geometry and Regions.
 */
function getBeamWidth(beamData = {}) {
  return Number(beamData.beamWidth ?? DEFAULT_BEAM_WIDTH);
}

/**
 * Main computation:
 * ray origin + angle -> collision/bounces -> points -> segments.
 */
function computeBeamPathFromRay({
  origin,
  initialDirectionRad,
  maxDistance,
  beamOffset = 0,
  beamWidth = DEFAULT_BEAM_WIDTH,
  maxBounces = 0,
  level,
  moduleId = MODULE_ID,
  debug = false
}) {
  const points = [];
  const collisionsOut = [];

  const elevation = origin.elevation ?? 0;

  let direction = initialDirectionRad;
  let bounces = 0;
  let deflections = 0;
  let remainingDistance = maxDistance;
  let lastCollisionEdgeId = null;

  let currentPoint = {
    x: origin.x,
    y: origin.y,
    elevation
  };

  logger.debug("BeamPathCalculator start", {
    origin,
    initialDirectionRad,
    maxDistance,
    beamOffset,
    beamWidth,
    maxBounces
  });

  if (beamOffset > 0) {
    currentPoint = {
      x: origin.x + Math.cos(direction) * beamOffset,
      y: origin.y + Math.sin(direction) * beamOffset,
      elevation
    };
  }

  points.push({ ...currentPoint });

  while (true) {
    const dest = foundry.canvas.geometry.Ray.fromAngle(
      currentPoint.x,
      currentPoint.y,
      direction,
      remainingDistance
    ).B;

    dest.elevation = elevation;

    const collisions = [
      ...getRayCollisions(currentPoint, dest, elevation, level),
      ...getOpticalCollisions(currentPoint, dest, elevation, level)
    ].sort((a, b) => Math.hypot(a.x - currentPoint.x, a.y - currentPoint.y)
      - Math.hypot(b.x - currentPoint.x, b.y - currentPoint.y) || Number(Boolean(a.optical)) - Number(Boolean(b.optical)));

    logger.debug("BeamPathCalculator collision candidates", {
      from: currentPoint,
      to: dest,
      collisionCount: collisions.length,
      collisions: summarizeCollisions(collisions, moduleId)
    });

    const hit = getFirstRelevantCollision(collisions, lastCollisionEdgeId, elevation);

    if (!hit) {
      points.push({
        x: dest.x,
        y: dest.y,
        elevation
      });
      break;
    }

    const { collision, edge } = hit;

    const endPoint = {
      x: collision.x,
      y: collision.y,
      elevation
    };

    points.push(endPoint);

    const mirror = getWallBeamConfig(edge, moduleId);
    const isMirror = mirror?.isMirror ?? false;

    logger.debug("BeamPathCalculator selected collision", {
      bounceIndex: bounces,
      point: endPoint,
      wallId: getEdgeWallDocument(edge)?.id ?? null,
      edgeId: edge.id ?? null,
      edgeType: edge.type ?? null,
      mirror,
      isMirror,
      remainingBounces: Math.max(0, Number(maxBounces) - bounces)
    });

    // The renderer needs the actual wall normal, not the perpendicular of the
    // incoming beam. Keep this as metadata; it must not change the traced ray.
    const contact = {
      point: endPoint,
      wallId: getEdgeWallDocument(edge)?.id ?? null,
      edgeId: edge.id ?? null,
      edgeType: edge.type ?? null,
      isMirror,
      bounceIndex: bounces,
      surfaceNormal: getSurfaceNormal(edge, direction),
      reflected: false,
      deflected: false
    };
    collisionsOut.push(contact);

    if (edge.type === "outerBounds") {
      logger.debug("BeamPathCalculator hit outer bounds, stopping", { bounceIndex: bounces });
      break;
    }

    const deflectionAngle = collision.optical ? wallDeflection(getEdgeWallDocument(edge)) : null;
    if (deflectionAngle !== null) {
      // Transmission shortens this leg's remaining range; it never grants a fresh
      // maxDistance or consumes a mirror bounce. Bound cyclic optical layouts.
      remainingDistance -= Math.hypot(endPoint.x - currentPoint.x, endPoint.y - currentPoint.y);
      if (deflections >= 100 || remainingDistance <= 1e-6) break;
      contact.deflected = true;
      contact.deflectionAngle = deflectionAngle;
      contact.deflectionIndex = deflections++;
      lastCollisionEdgeId = edge.id;
      direction += degreesToRadians(deflectionAngle);
      currentPoint = endPoint;
      continue;
    }

    if (!isMirror) {
      logger.debug("BeamPathCalculator hit non-mirror wall, stopping", { wallId: getEdgeWallDocument(edge)?.id ?? null, mirror });
      break;
    }

    if (bounces >= Number(maxBounces)) {
      logger.debug("BeamPathCalculator mirror hit but bounce budget exhausted", {
        wallId: getEdgeWallDocument(edge)?.id ?? null,
        bounces,
        maxBounces
      });
      break;
    }

    const incomingDirection = direction;
    const reflectedDirection = computeReflectionDirection(incomingDirection, edge);

    if (reflectedDirection == null) {
      logger.warn("BeamPathCalculator could not compute reflection", { edge: summarizeEdge(edge, moduleId) });
      break;
    }

    // A mirror flag alone does not prove that a reflection occurred: the
    // bounce budget or invalid wall geometry may have stopped the path.
    contact.reflected = true;
    lastCollisionEdgeId = edge.id;
    direction = reflectedDirection;
    currentPoint = endPoint;
    bounces += 1;
    remainingDistance = maxDistance;

    logger.debug("BeamPathCalculator reflected", {
      bounce: bounces,
      incomingDirectionRad: incomingDirection,
      incomingDirectionDeg: radiansToDegrees(incomingDirection),
      reflectedDirectionRad: reflectedDirection,
      reflectedDirectionDeg: radiansToDegrees(reflectedDirection)
    });
  }

  const segments = buildSegmentsFromPoints(points, {
    beamWidth,
    regionMinWidth: DEFAULT_BEAM_REGION_MIN_WIDTH,
    collisions: collisionsOut
  });
  const shapes = segments.map(segment => segment.shape).filter(Boolean);

  const totalLength = segments.reduce((sum, segment) => sum + segment.length, 0);

  return {
    points,
    segments,
    shapes,
    collisions: collisionsOut,
    totalLength
  };
}

/**
 * Queries Foundry canvas walls for collisions between the current ray segment and nearby edges.
 */
function getRayCollisions(currentPoint, dest, elevation, level) {
  if (!CONFIG?.Canvas?.polygonBackends?.move) return [];

  const collisions = CONFIG.Canvas.polygonBackends.move.testCollision(
    currentPoint,
    dest,
    {
      mode: "all",
      type: "light",
      level
    }
  ) ?? [];

  return collisions.filter((collision) => {
    const edges = Array.from(collision.edges ?? []);
    return edges.some((edge) => isRelevantEdge(edge, elevation));
  });
}

/** Native spatial query includes optical wall edges that light collision can omit. */
function getOpticalCollisions(origin, destination, elevation, level) {
  if (!level?.edges?.getEdges) return [];
  const rect = new PIXI.Rectangle(Math.min(origin.x, destination.x) - 1, Math.min(origin.y, destination.y) - 1,
    Math.abs(destination.x - origin.x) + 2, Math.abs(destination.y - origin.y) + 2);
  const edges = level.edges.getEdges(rect, {
    includeInnerBounds: false, includeOuterBounds: false,
    collisionTest: edge => edge.type === "wall" && isRelevantEdge(edge, elevation)
      && (isAttachedSolidEdge(edge) || isMirrorEdge(edge) || wallDeflection(getEdgeWallDocument(edge)) !== null)
  });
  const collisions = [];
  const rayEdge = new foundry.canvas.geometry.edges.Edge(origin, destination);
  for (const edge of edges) {
    const point = rayEdge.getIntersection(edge);
    // Exclude the exact departure point after reflection/transmission, including split
    // edges of the same native wall. No positional nudges or visible gaps.
    if (point && point.t0 > 1e-8 && point.t0 <= 1) collisions.push({ ...point, edges: new Set([edge]), optical: true });
  }
  return collisions;
}

/** Direct targeting rejects opaque barriers and optical bends that would divert its shot. */
export function isBeamLineBlocked(origin, destination, level) {
  const elevation = origin.elevation ?? 0;
  return getRayCollisions(origin, destination, elevation, level).length > 0
    || getOpticalCollisions(origin, destination, elevation, level)
      .some(collision => {
        const edge = [...collision.edges][0];
        return isAttachedSolidEdge(edge) || isMirrorEdge(edge) || Math.abs(wallDeflection(getEdgeWallDocument(edge))) > 1e-8;
      });
}

/** Attached solids stop a beam at the first Terrain segment, independently of native LIMITED vision. */
function isAttachedSolidEdge(edge) {
  const wall = getEdgeWallDocument(edge);
  return wall?.getFlag?.(MODULE_ID, "attachedWall")?.type === "solid"
    && !(wall.door && wall.ds === CONST.WALL_DOOR_STATES.OPEN);
}

/** Mirror optics apply independently of native sight/light restrictions; open doors do not reflect. */
function isMirrorEdge(edge) {
  const wall = getEdgeWallDocument(edge);
  return Boolean(getWallBeamConfig(edge)?.isMirror)
    && !(wall?.door && wall.ds === CONST.WALL_DOOR_STATES.OPEN);
}

/**
 * Selects the first collision that should affect the beam and avoids immediately re-hitting the same edge after a bounce.
 */
function getFirstRelevantCollision(collisions, lastCollisionEdgeId, elevation) {
  for (const collision of collisions) {
    const edges = Array.from(collision.edges ?? []);
    const edge = edges.find((candidate) => isRelevantEdge(candidate, elevation));

    if (!edge) continue;
    if (edge.id && edge.id === lastCollisionEdgeId) continue;

    return { collision, edge };
  }

  return null;
}

/**
 * Filters canvas edges so path calculation ignores irrelevant or elevation-incompatible walls.
 */
function isRelevantEdge(edge, elevation) {
  if (!edge) return false;

  if (edge.type === "outerBounds") return true;
  if (edge.type !== "wall") return false;

  const wallHeight = getEdgeWallDocument(edge)?.flags?.["wall-height"];

  if (!wallHeight) return true;

  const bottom = wallHeight.bottom ?? -Infinity;
  const top = wallHeight.top ?? Infinity;

  return elevation >= bottom && elevation <= top;
}


/**
 * Resolves V14 collision edge objects to the underlying WallDocument when available.
 */
function getEdgeWallDocument(edge) {
  return edge?.object?.document ?? edge?.object ?? null;
}

/**
 * Reads mirror/reactive behavior from the wall flags regardless of Foundry edge wrapper shape.
 */
function getWallBeamConfig(edge, moduleId = MODULE_ID) {
  const wallDocument = getEdgeWallDocument(edge);

  if (wallDocument?.getFlag) {
    return wallDocument.getFlag(moduleId, "mirror") ?? null;
  }

  return foundry.utils.getProperty(wallDocument, `flags.${moduleId}.mirror`) ?? null;
}

/**
 * Creates compact collision information for debug logs without dumping large Foundry objects.
 */
function summarizeCollisions(collisions = [], moduleId = MODULE_ID) {
  return collisions.map((collision, index) => ({
    index,
    x: collision.x,
    y: collision.y,
    edges: Array.from(collision.edges ?? []).map(edge => summarizeEdge(edge, moduleId))
  }));
}

/**
 * Creates compact edge/wall information for debug logs.
 */
function summarizeEdge(edge, moduleId = MODULE_ID) {
  const wallDocument = getEdgeWallDocument(edge);
  return {
    id: edge?.id ?? null,
    type: edge?.type ?? null,
    wallId: wallDocument?.id ?? null,
    hasDocument: Boolean(edge?.object?.document),
    hasObjectGetFlag: Boolean(edge?.object?.getFlag),
    mirror: getWallBeamConfig(edge, moduleId),
    a: edge?.a ? { x: edge.a.x, y: edge.a.y } : null,
    b: edge?.b ? { x: edge.b.x, y: edge.b.y } : null
  };
}

/**
 * Converts radians to degrees for human-readable logs.
 */
function radiansToDegrees(radians) {
  return Number(radians) * 180 / Math.PI;
}

/**
 * Computes the outgoing angle produced by reflecting the incoming ray over the wall segment normal.
 */
function computeReflectionDirection(incomingDirectionRad, edge) {
  if (!edge?.a || !edge?.b) return null;

  const wallDX = edge.b.x - edge.a.x;
  const wallDY = edge.b.y - edge.a.y;

  const wallLength = Math.hypot(wallDX, wallDY);
  if (wallLength <= 0) return null;

  const incident = {
    x: Math.cos(incomingDirectionRad),
    y: Math.sin(incomingDirectionRad)
  };

  const wallVec = {
    x: wallDX / wallLength,
    y: wallDY / wallLength
  };

  const normal = {
    x: -wallVec.y,
    y: wallVec.x
  };

  const dot = incident.x * normal.x + incident.y * normal.y;

  const reflected = {
    x: incident.x - 2 * dot * normal.x,
    y: incident.y - 2 * dot * normal.y
  };

  return Math.atan2(reflected.y, reflected.x);
}

/** Return a unit wall normal facing the incident side, or null for a degenerate edge. */
function getSurfaceNormal(edge, incomingDirectionRad) {
  if (!edge?.a || !edge?.b) return null;
  const dx = edge.b.x - edge.a.x, dy = edge.b.y - edge.a.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const normal = { x: -dy / length, y: dx / length };
  if (normal.x * Math.cos(incomingDirectionRad) + normal.y * Math.sin(incomingDirectionRad) > 0) {
    normal.x *= -1;
    normal.y *= -1;
  }
  return normal;
}

/**
 * Converts final beam points into segment records with normals, lengths, visual rectangles, Region-ready shape rectangles, and collision metadata.
 *
 * This is the single geometry source for the beam footprint. The renderer, Regions, and future shaders should consume this
 * output instead of recalculating rectangles elsewhere. Region shapes intentionally use a minimum width so very thin beams
 * still produce usable Region areas.
 */
function buildSegmentsFromPoints(points, { beamWidth = DEFAULT_BEAM_WIDTH, regionMinWidth = DEFAULT_BEAM_REGION_MIN_WIDTH, collisions = [] } = {}) {
  const segments = [];
  let distance = 0;
  let collisionIndex = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];

    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);

    if (length <= 0) {
      if (approximatelySamePoint(collisions[collisionIndex]?.point, end)) collisionIndex++;
      continue;
    }

    const direction = Math.atan2(dy, dx);

    const normal = {
      x: -dy / length,
      y: dx / length
    };

    const rectangle = buildSegmentRectangle(start, end, normal, beamWidth);
    const shapeWidth = Math.max(Number(beamWidth) || 0, Number(regionMinWidth) || 0);
    const shapeRectangle = buildSegmentRectangle(start, end, normal, shapeWidth);
    const shape = buildSegmentShape(shapeRectangle);

    // A reflected path can revisit the exact same point. Consume contacts in
    // traversal order so its final visit keeps its own bounce/terminal status.
    const collision = approximatelySamePoint(collisions[collisionIndex]?.point, end)
      ? collisions[collisionIndex++] : null;

    segments.push({
      index: segments.length,
      start,
      end,
      dx,
      dy,
      length,
      direction,
      startDistance: distance,
      endDistance: distance + length,
      normal,
      rectangle,
      shapeRectangle,
      shapeWidth,
      shape,

      wallId: collision?.wallId ?? null,
      edgeId: collision?.edgeId ?? null,
      edgeType: collision?.edgeType ?? null,
      collision: collision ?? null
    });
    distance += length;
  }

  return segments;
}

/**
 * Builds the four-corner beam footprint for one segment with the desired width.
 */
export function buildSegmentRectangle(start, end, normal, width) {
  const half = width / 2;

  const ox = normal.x * half;
  const oy = normal.y * half;

  return [
    {
      x: start.x + ox,
      y: start.y + oy,
      elevation: start.elevation
    },
    {
      x: end.x + ox,
      y: end.y + oy,
      elevation: end.elevation
    },
    {
      x: end.x - ox,
      y: end.y - oy,
      elevation: end.elevation
    },
    {
      x: start.x - ox,
      y: start.y - oy,
      elevation: start.elevation
    }
  ];
}

/**
 * Converts one pre-sized segment footprint into a Foundry Region-compatible polygon shape.
 *
 * We intentionally build this during path calculation so downstream consumers share the exact same area without paying
 * for another conversion pass.
 */
function buildSegmentShape(rectangle) {
  if (!Array.isArray(rectangle) || rectangle.length < 4) return null;

  return {
    type: "polygon",
    points: rectangle.flatMap(point => [Number(point.x), Number(point.y)])
  };
}

/**
 * Compare coordinates within half a pixel when associating a collision with a segment endpoint.
 */
function approximatelySamePoint(a, b, epsilon = 0.5) {
  if (!a || !b) return false;

  return (
    Math.abs(a.x - b.x) <= epsilon &&
    Math.abs(a.y - b.y) <= epsilon
  );
}

/**
 * Converts degrees to radians for trigonometric beam calculations.
 */
function degreesToRadians(degrees) {
  return Number(degrees) * Math.PI / 180;
}

/** Sample the canonical path without rebuilding another segment list. */
export function sampleBeamPath(path, distance) {
  if (!path?.totalLength) return null;
  const d = ((distance % path.totalLength) + path.totalLength) % path.totalLength;
  const segment = path.segments.find(s => d >= s.startDistance && d < s.endDistance)
    ?? path.segments.at(-1);
  const local = d - segment.startDistance;
  return {
    x: segment.start.x + segment.dx / segment.length * local,
    y: segment.start.y + segment.dy / segment.length * local,
    segmentIndex: segment.index,
    localDistance: local,
    rotation: segment.direction,
    progress: d / path.totalLength,
    normal: segment.normal
  };
}
