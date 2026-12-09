import { RockyChasmShaderStyle } from "./RockyChasmShaderStyle.js";
import { WaterJetShaderStyle } from "./WaterJetShaderStyle.js";
import { RhodiumShaderStyle } from "./RhodiumShaderStyle.js";
/** Register procedural styles. Each class owns its GLSL and uniform defaults. */
import { ArcaneFlameShaderStyle } from "./ArcaneFlameShaderStyle.js";
import { BraidedLightningShaderStyle } from "./BraidedLightningShaderStyle.js";
import { WallOfFireShaderStyle } from "./WallOfFireShaderStyle.js";
import { LaserShaderStyle } from "./LaserShaderStyle.js";
import { LightningShaderStyle } from "./LightningShaderStyle.js";
import { FbmLightningShaderStyle } from "./FbmLightningShaderStyle.js";
import { TechWaveShaderStyle } from "./TechWaveShaderStyle.js";
import { VeinsShaderStyle } from "./VeinsShaderStyle.js";
import { FracturesShaderStyle } from "./FracturesShaderStyle.js";
import { TendrilsShaderStyle } from "./TendrilsShaderStyle.js";
import { TornadoShaderStyle } from "./TornadoShaderStyle.js";
import { SmokyFireShaderStyle } from "./SmokyFireShaderStyle.js";
import { ElectroShaderStyle } from "./ElectroShaderStyle.js";
import { ChainLightShaderStyle } from "./ChainLightShaderStyle.js";
import { DemonicChainShaderStyle } from "./DemonicChainShaderStyle.js";

/**
 * Register procedural mesh materials independently of the particle-engine setting.
 */
export function registerShaderStyles(registry) {
  registry.register(LaserShaderStyle);
  registry.register(WaterJetShaderStyle);
  registry.register(RhodiumShaderStyle);
  registry.register(WallOfFireShaderStyle);
  registry.register(LightningShaderStyle);
  registry.register(BraidedLightningShaderStyle);
  registry.register(ArcaneFlameShaderStyle);
  registry.register(FbmLightningShaderStyle);
  registry.register(TechWaveShaderStyle);
  registry.register(VeinsShaderStyle);
  registry.register(TendrilsShaderStyle);
  registry.register(FracturesShaderStyle);
  registry.register(RockyChasmShaderStyle);
  registry.register(TornadoShaderStyle);
  registry.register(SmokyFireShaderStyle);
  registry.register(ElectroShaderStyle);
  registry.register(ChainLightShaderStyle);
  registry.register(DemonicChainShaderStyle);
}
