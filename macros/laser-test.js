/**
 * GM smoke test using the public API. Select a live Token on the viewed Scene.
 * Distances are canvas pixels; angleOffset is relative to the Token's Foundry
 * heading. This creates a persistent definition, so each run
 * adds another independent beam rather than replacing a temporary preview.
 */
const api = game.modules.get("foundry-beams")?.api;
if (!api) return ui.notifications.error("Foundry Beams API not available.");

const token = canvas.tokens.controlled[0];
if (!token) return ui.notifications.warn("Select one token first.");

await api.createBeamForToken(token, {
  angleOffset: 0,
  maxDistance: 3000,
  maxBounces: 3,
  elevationOffset: 0,
  style: {
    type: "laser-particle",
    // Use the material defaults so this macro exercises the current atlas,
    // contact sprites and world-selected engine instead of an old circle layer.
    config: { colorHex: "#ff0000" }
  },
  metadata: { source: "laser-test-macro" }
});

api.diagnostics();
