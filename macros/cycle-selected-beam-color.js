/** Cycle one explicitly chosen ordinal, rather than silently selecting the first beam in a list. */
const ordinal = 0; // Zero is Beam 1. Set this to the ordinal of the beam you intend to control.
const api = game.modules.get("foundry-beams")?.api;
const token = canvas.tokens.controlled[0];
if (!api) return ui.notifications.error("Foundry Beams is not active.");
if (!token) return ui.notifications.warn("Select an emitter Token first.");
try {
  const beams = await api.getBeamsForToken(token);
  const beam = beams.find(candidate => candidate.ordinal === ordinal);
  if (!beam) return ui.notifications.warn(`No beam with ordinal ${ordinal} is configured.`);
  await api.cycleBeamColor(beam.id);
} catch (error) { ui.notifications.error(error.message); }
