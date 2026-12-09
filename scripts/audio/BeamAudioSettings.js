/** Optional beam audio data. These settings belong to the beam, not to its visual material. */
export const DEFAULT_BEAM_AUDIO = Object.freeze({
  enabled: false,
  path: "",
  volume: 0.5,
  widthMultiplier: 2
});

/** Resolve a fresh configuration; missing audio on an existing definition means silence. */
export function resolveBeamAudio(config) {
  validateBeamAudio(config);
  const resolved = { ...DEFAULT_BEAM_AUDIO, ...config };
  validateBeamAudio(resolved, true);
  resolved.path = resolved.path.trim();
  return resolved;
}

/** Validate partial command patches or a complete configuration before the writer saves it. */
export function validateBeamAudio(config, complete = false) {
  if (config === undefined) return;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Beam audio must be an object.");
  for (const key of Object.keys(config)) {
    if (!Object.hasOwn(DEFAULT_BEAM_AUDIO, key)) throw new Error("Unknown beam audio field: " + key);
  }
  if (config.enabled !== undefined && typeof config.enabled !== "boolean") throw new Error("Beam audio enabled must be a boolean.");
  if (config.path !== undefined && typeof config.path !== "string") throw new Error("Beam audio path must be a string.");
  if (config.volume !== undefined && (!Number.isFinite(config.volume) || config.volume < 0 || config.volume > 1)) {
    throw new Error("Beam audio volume must be between 0 and 1.");
  }
  if (config.widthMultiplier !== undefined && (!Number.isFinite(config.widthMultiplier)
    || config.widthMultiplier < 0.1 || config.widthMultiplier > 100)) {
    throw new Error("Beam audio width multiplier must be between 0.1 and 100.");
  }
  if (complete && config.enabled && !config.path?.trim()) throw new Error("Select an audio file before enabling beam sound.");
}
