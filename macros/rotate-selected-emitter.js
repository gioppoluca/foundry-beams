/** Rotate the Token and all of its beams; change the increment to suit the puzzle or encounter. */
const degrees = 30;
const api = game.modules.get("foundry-beams")?.api;
const token = canvas.tokens.controlled[0];
if (!api) return ui.notifications.error("Foundry Beams is not active.");
if (!token) return ui.notifications.warn("Select an emitter Token first.");
try { await api.rotateEmitterBy(token.document.uuid, degrees); }
catch (error) { ui.notifications.error(error.message); }
