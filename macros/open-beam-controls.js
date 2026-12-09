/** Open the selected emitter's local HUD. Permissions are checked again when each command reaches the GM. */
const api = game.modules.get("foundry-beams")?.api;
const token = canvas.tokens.controlled[0];
if (!api) return ui.notifications.error("Foundry Beams is not active.");
if (!token) return ui.notifications.warn("Select an emitter Token first.");
try { await api.openHudForToken(token); }
catch (error) { ui.notifications.error(error.message); }
