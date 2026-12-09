/** Pure contact planes from an existing path. Used by sprite fitting and Token hit detection. */

/** Return the two incident-side planes of an already calculated path segment. */
export function segmentPlanes(path, segment) {
  const tangent = { x: segment.dx / segment.length, y: segment.dy / segment.length };
  const previous = path.segments[segment.index - 1];
  const contact = previous?.collision;
  const startNormal = contact?.reflected ? contact.surfaceNormal
    : contact?.deflected && contact.surfaceNormal
      ? (contact.surfaceNormal.x * tangent.x + contact.surfaceNormal.y * tangent.y >= 0
        ? contact.surfaceNormal : { x: -contact.surfaceNormal.x, y: -contact.surfaceNormal.y }) : null;
  return [
    { point: segment.start, normal: startNormal ?? tangent },
    { point: segment.end, normal: segment.collision?.surfaceNormal ?? { x: -tangent.x, y: -tangent.y } }
  ];
}

/** Signed distance to a plane whose unit normal points toward the allowed side. */
export function dotDifference(point, origin, normal) {
  return (point.x - origin.x) * normal.x + (point.y - origin.y) * normal.y;
}
