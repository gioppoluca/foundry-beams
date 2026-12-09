/** Built-in catalog, loaded by BeamStyleRegistry. Registration runs on every client. */
import { registerParticleStyles } from "./particle/index.js";
import { registerShaderStyles } from "./shader/index.js";

/**
 * Register both built-in style families with the supplied registry on every client.
 */
export function registerAllBeamStyles(registry) {
  registerParticleStyles(registry);
  registerShaderStyles(registry);
}
