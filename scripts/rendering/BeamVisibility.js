/** Client-only Level eligibility; Tile/surface occlusion remains Foundry's job. */
export class BeamVisibility {
  /**
   * Build this observer's allowed Level set: owned controlled tokens, assigned character fallback,
   * or the viewed Level. Visible-Level links are directional and are not expanded recursively.
   */
  static context(scene = canvas.scene) {
    const viewed = scene?.levels?.find(level => level.isView);
    let observers = [];
    if (!game.user.isGM) {
      observers = (canvas.tokens?.controlled ?? [])
        .map(token => token.document)
        .filter(doc => doc.isOwner && doc.parent?.id === scene?.id);
      if (!observers.length && game.user.character?.id) {
        observers = [...scene.tokens].filter(doc =>
          doc.isOwner && doc.actorId === game.user.character.id);
      }
    }
    const ids = new Set(observers.map(doc => levelId(doc.level)).filter(Boolean));
    if (!ids.size && viewed) ids.add(viewed.id);
    const allowed = new Set();
    for (const id of ids) {
      const level = scene?.levels?.get(id);
      if (!level) continue;
      allowed.add(id);
      for (const visible of level.visibility.levels) allowed.add(visible);
    }
    return {
      observerLevels: [...ids].sort(),
      allowedLevels: [...allowed].sort(),
      key: JSON.stringify([...allowed].sort())
    };
  }

  /**
   * Test whether the emitter's Level is eligible for local effects. This does not test Tile occlusion.
   */
  static allows(tokenSource, context) {
    return context.allowedLevels.includes(tokenSource.levelId);
  }
}

/**
 * Normalize a prepared Level document or persisted Level ID to the same string representation.
 */
function levelId(value) {
  return typeof value === "string" ? value : value?.id ?? null;
}
