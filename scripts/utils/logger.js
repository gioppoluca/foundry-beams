/**
 * Module logger. It centralizes debug gating, caller location detection, and normalized log formatting.
 */
import { MODULE_ID } from "./constants.js";

/**
 * Checks the debug setting before verbose logs are emitted.
 */
function isDebugEnabled() {
  return game.settings.get(MODULE_ID, "debug"); 
}

/**
 * Attempts to include the source file and line number of the logger caller.
 */
function getCallerLocation() {
  const stack = new Error().stack?.split("\n") ?? [];

  for (const line of stack) {
    if (line.includes("scripts/utils/logger.js")) continue;
    if (line.includes("getCallerLocation")) continue;
    if (line.includes("log(")) continue;

    const match = line.match(/\(?([^()\s]+\.js):(\d+):(\d+)\)?$/);
    if (!match) continue;

    const file = match[1].split("/").slice(-2).join("/");
    return `${file}:${match[2]}:${match[3]}`;
  }

  return "unknown";
}

/**
 * Converts thrown values into log-friendly error objects.
 */
function normalizeError(error) {
  if (!(error instanceof Error)) return error;
  return {
    name: error.name,
    message: error.message,
    stack: error.stack
  };
}

/**
 * Formats and emits one logger message at the requested level.
 */
function log(level, fn, message, data, force = false) {
  if (!force && level === "DEBUG" && !isDebugEnabled()) return;
  const location = getCallerLocation();
  const prefix = `${MODULE_ID} | ${level} | ${location}`;
  const normalizedData = normalizeError(data);

  if (normalizedData === undefined) fn(prefix, message);
  else fn(prefix, message, normalizedData);
}

/**
 * Logger facade used by the module to emit debug, info, warning, and error messages consistently.
 */
export const logger = {
  /**
   * Emits a debug log only when the module debug setting is enabled.
   */
  debug(message, data) { log("DEBUG", console.debug.bind(console), message, data); },
  /**
   * Emits an informational log regardless of the debug setting.
   */
  info(message, data) { log("INFO", console.info.bind(console), message, data, true); },
  /**
   * Emits a warning log regardless of the debug setting.
   */
  warn(message, data) { log("WARN", console.warn.bind(console), message, data, true); },
  /**
   * Emits an error log regardless of the debug setting.
   */
  error(message, data) { log("ERROR", console.error.bind(console), message, data, true); }
};
