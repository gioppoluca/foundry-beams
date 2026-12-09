/** Register particle styles here so every client can resolve their persisted IDs. */
import { LaserParticleStyle } from "./LaserParticleStyle.js";
import { LightningParticleStyle } from "./LightningParticleStyle.js";
import { ElectricityParticleStyle } from "./ElectricityParticleStyle.js";
import { IceParticleStyle } from "./IceParticleStyle.js";
import { GasParticleStyle } from "./GasParticleStyle.js";
import { ElectricalSheetStyle } from "./ElectricalSheetStyle.js";
import { AcidParticleStyle } from "./AcidParticleStyle.js";
import { RockSpikesParticleStyle } from "./RockSpikesParticleStyle.js";
import { RadiantParticleStyle } from "./RadiantParticleStyle.js";
import { SkeletalHandsParticleStyle } from "./SkeletalHandsParticleStyle.js";
import { SpectralParticleStyle } from "./SpectralParticleStyle.js";

/**
 * Register the eleven particle presets on every client; backend selection remains per-beam or world-wide.
 */
export function registerParticleStyles(registry) {
  registry.register(LaserParticleStyle);
  registry.register(LightningParticleStyle);
  registry.register(ElectricityParticleStyle);
  registry.register(IceParticleStyle);
  registry.register(GasParticleStyle);
  registry.register(ElectricalSheetStyle);
  registry.register(AcidParticleStyle);
  registry.register(RockSpikesParticleStyle);
  registry.register(RadiantParticleStyle);
  registry.register(SkeletalHandsParticleStyle);
  registry.register(SpectralParticleStyle);
}
