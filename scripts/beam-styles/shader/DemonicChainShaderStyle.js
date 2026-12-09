/** Spiked spectral chain: visible contours, transparent faces and travelling light fill. */
import { ChainLightShaderStyle, chainShaderDefinition, CHAIN_PARAMETERS } from "./ChainLightShaderStyle.js";

const shaderDefinition = {
  ...chainShaderDefinition,
  name: "shader-demonic-chain",
  demonic: true,
  defaultMetalColor: 0xc13b32,
  defaultConfig: {
    ...chainShaderDefinition.defaultConfig,
    color: 0xffc15a,
    wireThickness: 0.045,
    outlineWidth: 0.008
  }
};

export class DemonicChainShaderStyle extends ChainLightShaderStyle {
  static id = shaderDefinition.name;
  static label = "Demonic Chain Shader";
  static shaderDefinition = shaderDefinition;
  static editorLabel = "foundry-beams.DemonicChain.Title";
  static editorNumbers = [
    ...CHAIN_PARAMETERS.map(p => ({
      path: `shader.${p.key}`, label: `foundry-beams.DemonicChain.${p.key}`,
      hint: `foundry-beams.DemonicChain.${p.key}Hint`, min: p.min, max: p.max, step: p.step
    })),
    {
      path: "shader.outlineWidth", label: "foundry-beams.DemonicChain.outlineWidth",
      hint: "foundry-beams.DemonicChain.outlineWidthHint", min: 0.002, max: 0.025, step: 0.001
    }
  ];
}
