import { BaseBeamStyle } from "../BaseBeamStyle.js";
import { ShaderBeamEffect } from "./ShaderBeamEffect.js";

/**
 * Material rules for procedural shaders. Each concrete style owns its GLSL and
 * uniform defaults; ShaderBeamEffect only turns the resolved config into meshes.
 */
export class ShaderBeamStyle extends BaseBeamStyle {
  static family = "shader";
  static shaderDefinition = null;
  static supportsPathUpdates = false;

  /** Optional point accents; concrete materials return data, never allocate canvas resources. */
  static getPointEffects(_context) {
    return [];
  }

  /** Return material drawing data; the default quad is the unchanged logical segment rectangle. */
  static getSegmentDrawing({ segment }) {
    return { rectangle: segment.rectangle };
  }

  /**
   * Wrap the concrete GLSL definition's defaults in the persisted shader/baseline config shape.
   */
  static createDefaultConfig() {
    const shaderDefinition = this.shaderDefinition ?? {};
    return {
      shader: {
        program: shaderDefinition.name ?? this.id,
        ...foundry.utils.deepClone(shaderDefinition.defaultConfig ?? {})
      },
      baseLine: foundry.utils.deepClone(shaderDefinition.defaultBaseLine ?? {
        enabled: false
      })
    };
  }

  /**
   * Construct a mesh effect with this concrete definition; shaders do not select a particle backend.
   */
  static createEffect(context) {
    return new ShaderBeamEffect({
      ...context,
      styleClass: this
    });
  }

  /**
   * Flatten material settings into mesh uniforms while retaining common tint, elevation and width precedence.
   */
  static resolveConfig(context) {
    const config = super.resolveConfig(context);
    const definition = this.shaderDefinition;
    const baseLine = config.baseLine ?? {};
    const shader = { ...config.shader, width: context.beam.beamWidth };
    const color = config.colorHex ?? shader.color ?? baseLine.color ?? definition.defaultConfig.color;

    // Keep the material's existing precedence: explicit shader attributes win
    // over baseline attributes, while colorHex remains the common tint override.
    return foundry.utils.mergeObject({
      ...definition.defaultConfig,
      id: config.id,
      elevation: config.elevation,
      shaderName: definition.name,
      color,
      alpha: Number(baseLine.alpha ?? shader.alpha ?? definition.defaultConfig.alpha)
    }, {
      ...shader, color, shaderName: definition.name
    }, { inplace: false });
  }
}
