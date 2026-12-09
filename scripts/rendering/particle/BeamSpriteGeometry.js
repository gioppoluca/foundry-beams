/** Contact-plane geometry shared by sprite materials. No wall queries or Document changes occur here. */

// Keep the sprite-facing exports while geometry owns the shared path-plane rules.
export { segmentPlanes, dotDifference } from "../../geometry/BeamContactGeometry.js";

/** Project a trimmed, anchored sprite quad onto a contact normal; optional scaleY supports a thin axial strip. */
export function minimumProjection(particle, rotation, scale, normal, scaleY) {
  const texture = particle.texture, original = texture.orig ?? texture;
  const trim = texture.trim ?? { x: 0, y: 0, width: original.width, height: original.height };
  const x0 = trim.x - particle.anchor.x * original.width, y0 = trim.y - particle.anchor.y * original.height;
  const along = Math.cos(rotation) * normal.x + Math.sin(rotation) * normal.y;
  const across = -Math.sin(rotation) * normal.x + Math.cos(rotation) * normal.y;
  // Preserve the original isotropic calculation for the laser. Ice may keep
  // the strip thin while increasing its longitudinal overlap on long paths.
  if (scaleY === undefined) return scale * (Math.min(x0 * along, (x0 + trim.width) * along)
    + Math.min(y0 * across, (y0 + trim.height) * across));
  return scale * Math.min(x0 * along, (x0 + trim.width) * along)
    + scaleY * Math.min(y0 * across, (y0 + trim.height) * across);
}

