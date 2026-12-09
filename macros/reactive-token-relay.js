/**
 * Script Macro target for BOTH Token-receiver enter and exit.
 * Enable the receiver's configured outgoing beams, then let this Macro control
 * their independent Activated switch while any OTHER beam hits the receiver.
 */
const api = game.modules.get("foundry-beams")?.api;
const receiver = typeof event === "object" ? event?.targetTokenDocument : null;
if (!api || !receiver || receiver.parent?.tokens.get(receiver.id) !== receiver) return;

const state = await api.getTokenBeamHits(receiver);
if (!state.evaluated) return;
const outgoing = await api.getBeamsForToken(receiver);
if (!outgoing.some(beam => (beam.active !== false) !== state.hit)) return;

// Use setters, not toggles. Repeated notifications then remain harmless and
// independent disabled beam definitions stay disabled as configured by the GM.
if (state.hit) await api.activateBeamById(receiver);
else await api.disactivateBeamById(receiver);
