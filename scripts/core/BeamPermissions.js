/**
 * Shared control policy for HUD visibility and GM command validation.
 *
 * Ownership grants operational controls, not Scene configuration rights.
 * Configured puzzle dials are public by default, as in the original module;
 * explicit owner/GM policies can restrict them. Dial mode and palette still
 * constrain non-owner controls. The local HUD is a convenience, not enforcement.
 */
export class BeamPermissions {
  /** Match the original public puzzle HUD when no explicit access policy was stored. */
  static scope(beam) {
    return beam.hud?.playerControl ?? "everyone";
  }

  /** Test the requesting user's Token update permission, never the receiving GM's isOwner getter. */
  static owns(tokenDocument, user = game.user) {
    if (user.isGM) return true;
    if (typeof tokenDocument?.canUserModify === "function") return tokenDocument.canUserModify(user, "update");
    if (typeof tokenDocument?.testUserPermission === "function") return tokenDocument.testUserPermission(user, "OWNER");
    return user === game.user && Boolean(tokenDocument?.isOwner);
  }

  /** Allow a bounded operation for an owner or an explicitly public puzzle beam on the viewed Scene. */
  static canControl(beam, tokenDocument, user = game.user, operation = "toggle") {
    if (user.isGM) return true;
    if (!beam || !tokenDocument || user.active === false) return false;
    const viewed = typeof user.viewedScene === "string" ? user.viewedScene : user.viewedScene?.id;
    if (viewed && viewed !== tokenDocument.parent.id) return false;
    const scope = this.scope(beam);
    if (scope === "none") return false;
    const owner = this.owns(tokenDocument, user);
    if (scope !== "everyone" && !owner) return false;
    if (owner) return true;
    if (viewed !== tokenDocument.parent.id) return false;
    const mode = Number(beam.hud?.controlHudMode ?? 0);
    if (!mode) return false;
    return operation === "color" ? Boolean(mode & 1)
      : operation === "rotation" ? Boolean(mode & 2) : true;
  }

  /** Reject a disallowed operation again on the executing GM, even if a client bypasses its HUD. */
  static assertControl(beam, tokenDocument, user, operation) {
    if (!this.canControl(beam, tokenDocument, user, operation)) {
      throw new Error(`You cannot ${operation} beam ${beam?.id ?? "unknown"}.`);
    }
  }

  /** Include configured, permitted beams in the dial window even when they are currently switched off. */
  static hasHud(beam, tokenDocument, user = game.user) {
    return Number(beam.hud?.controlHudMode ?? 0) > 0
      && this.canControl(beam, tokenDocument, user, "toggle");
  }
}
