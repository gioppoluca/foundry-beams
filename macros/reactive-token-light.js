/**
 * Script Macro target for BOTH Token-receiver enter and exit.
 * Set LIGHT_ON to the desired native light radii. An independent receiver or an
 * emitter can use this Macro; it does not change outgoing beam activation.
 */
const LIGHT_ON = { bright: 10, dim: 20 };
const api = game.modules.get("foundry-beams")?.api;
const receiver = typeof event === "object" ? event?.targetTokenDocument : null;
if (!api || !receiver || receiver.parent?.tokens.get(receiver.id) !== receiver) return;

// Read the CURRENT aggregate state: an earlier queued exit must not extinguish
// a receiver that is still hit by another beam or has since been hit again.
const state = await api.getTokenBeamHits(receiver);
if (!state.evaluated) return;
const desired = state.hit ? LIGHT_ON : { bright: 0, dim: 0 };
const light = receiver.toObject().light ?? {};
if (Number(light.bright ?? 0) !== desired.bright || Number(light.dim ?? 0) !== desired.dim) {
  await receiver.update({ "light.bright": desired.bright, "light.dim": desired.dim });
}
