/** Toggle every configured beam on the selected Token using the original macro entry point. */
const api = game.modules.get("foundry-beams")?.api;
const token = canvas.tokens.controlled[0];
if (!api) return ui.notifications.error("Foundry Beams is not active.");
if (!token) return ui.notifications.warn("Select an emitter Token first.");
try { await api.toggleBeamById(token.document.uuid); }
catch (error) { ui.notifications.error(error.message); }
