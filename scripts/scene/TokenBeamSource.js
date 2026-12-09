/**
 * Coherent V14 Token pose. Logical snapshots use the public source export;
 * visual snapshots use prepared/interpolated document values.
 */
export class TokenBeamSource {
  /**
   * Build a coherent emitter snapshot from committed source data or the prepared visual pose.
   * Apply explicit update fields together and convert Foundry rotation to the ray angle convention.
   */
  static fromTokenDocument(doc, changes = {}, { visual = false } = {}) {
    if (!doc?.uuid) throw new Error("A TokenDocument is required.");
    const source = visual ? doc : doc.toObject();
    const flat = foundry.utils.flattenObject(changes);
    // Explicit update fields override the same coherent source snapshot.
    const value = key => Object.hasOwn(flat, key) ? flat[key] : source[key];
    const x = Number(value("x"));
    const y = Number(value("y"));
    const width = Number(value("width"));
    const height = Number(value("height"));
    const rotation = Number(value("rotation"));
    const elevation = Number(value("elevation"));
    const level = value("level") ?? doc.level;
    const center = doc.getCenterPoint({ x, y, width, height, elevation });
    return {
      uuid: doc.uuid, id: doc.id, name: doc.name, sceneId: doc.parent.id,
      // Foundry heading zero points down. Canvas ray zero is +X with +Y down,
      // so both committed and prepared poses use the same +90 conversion.
      x, y, width, height, rotation, elevation, beamAngle: rotation + 90,
      levelId: typeof level === "string" ? level : level?.id ?? null,
      gridSize: doc.parent.grid.size,
      center: { x: center.x, y: center.y, elevation }
    };
  }

  /**
   * Resolve an emitter only within its owning Scene and verify the full UUID before reading its pose.
   */
  static fromBeam(scene, beam, options = {}) {
    const id = beam.originTokenUuid?.split(".Token.").at(-1);
    const doc = scene.tokens.get(id);
    if (!doc || doc.uuid !== beam.originTokenUuid) return null;
    return this.fromTokenDocument(doc, {}, options);
  }
}
