/**
 * Read-only native audio check on this client. A selected emitter limits the
 * report; otherwise it includes every active beam, including when a listener
 * Token rather than an emitter is selected.
 * Configure a beam sound first, then run this as a Script macro on GM/player
 * browsers. The console compares native listener gain with actual Sound state;
 * it does not start playback, change definitions or add sources.
 */
const api = game.modules.get("foundry-beams")?.api;
const token = canvas.tokens.controlled[0];
if (!api) return ui.notifications.warn("Foundry Beams is not available.");

let beams = token ? await api.getBeamsForToken(token) : [];
if (!beams.length) beams = api.getBeams();
const listeners = canvas.sounds.getListenerPositions();
const rows = [];
for (const beam of beams) {
  const prefix = "foundry-beams.audio." + beam.id + ".";
  for (const source of canvas.sounds.sources.values()) {
    if (!source.sourceId.startsWith(prefix)) continue;
    let multiplier = 0;
    for (const listener of listeners) multiplier = Math.max(multiplier, source.getVolumeMultiplier(listener, { easing: false }));
    rows.push({
      beam: beam.id, source: source.sourceId, x: source.data.x, y: source.data.y,
      level: source.data.level, elevation: source.data.elevation,
      nativeListenerGain: multiplier, configuredVolume: source.data.volume,
      loaded: source.sound?.loaded, playing: source.sound?.playing,
      soundVolume: source.sound?.volume, polygonVertices: (source.shape?.points.length ?? 0) / 2
    });
  }
}
console.table(rows);
console.info("Beam audio listeners", listeners, "Audio locked", game.audio?.locked);
ui.notifications.info(rows.length ? "Beam audio: native source details are in the console." : "No active beam sound sources for this Token.");
