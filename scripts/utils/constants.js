/** Stable module/flag identifiers and defaults used by definitions, geometry and UI. */
export const MODULE_ID = "foundry-beams";
export const FLAGS_KEY = "beams";
export const SOCKET_NAME = `module.${MODULE_ID}`;

export const DEFAULT_BEAM_MAX_DISTANCE = 3000;
export const DEFAULT_BEAM_MAX_BOUNCES = 0;
export const DEFAULT_BEAM_STYLE = "laser-particle";
export const DEFAULT_BEAM_WIDTH = 8;

// Minimum scene-unit/pixel width used for Region shapes.
// Beam visuals can be thinner, but Regions need a practical interaction footprint.
export const DEFAULT_BEAM_REGION_MIN_WIDTH = 30;
