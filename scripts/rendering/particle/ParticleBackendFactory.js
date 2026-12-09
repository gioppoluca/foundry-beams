/** Narrow engine boundary: create(), updatePath(path), destroy(), status(). */
import { MODULE_ID } from "../../utils/constants.js";
import { NativeParticleBackend } from "./backends/NativeParticleBackend.js";
import { PixiParticleBackend } from "./backends/PixiParticleBackend.js";

const engines = new Map([
  [NativeParticleBackend.id, NativeParticleBackend],
  [PixiParticleBackend.id, PixiParticleBackend]
]);

/**
 * Use the world default in release mode; development mode enables per-beam overrides.
 */
export function resolveParticleBackend(config) {
  // Retain stored development overrides, but only apply them in development mode.
  const override = game.settings.get(MODULE_ID, "developmentMode") ? config.particleBackend : null;
  const id = override ?? game.settings.get(MODULE_ID, "particleBackend");
  if (!engines.has(id)) throw new Error("Unknown particle backend: " + id);
  return id;
}

/**
 * Instantiate only the requested engine. Capability failures do not silently select another backend.
 */
export function createParticleBackend(id, context) {
  const Engine = engines.get(id);
  if (!Engine) throw new Error("Unknown particle backend: " + id);
  return new Engine(context);
}
