import { ShaderBeamEffect } from "../../rendering/shader/ShaderBeamEffect.js";

/** Reconstruct sharp chain surfaces and bloom only their emissive channels. */
export const chainGlowFragment = `
precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec4 inputSize;
uniform vec4 inputClamp;
uniform vec3 uColor;
uniform vec3 uMetalColor;
uniform float uDemonic;
uniform float uGlowStrength;
uniform float uGlowRadius;

vec3 emission(vec4 data) {
  return uColor*data.b+uDemonic*uMetalColor*data.r;
}

void main(void) {
  vec4 data = texture2D(uSampler, vTextureCoord);
  vec3 sharp = min(uMetalColor*data.r+vec3(data.g)+uColor*data.b, vec3(data.a));
  if (uGlowStrength <= 0.0) {
    gl_FragColor = vec4(sharp, data.a);
    return;
  }
  // Gaussian-weighted spiral covers a three-sigma disc. Linear sampling and
  // padding let the halo extend past the original mesh without clipping it.
  vec3 bloom = vec3(0.0);
  float weightSum = 0.0;
  for (int i=0; i<64; i++) {
    float radius = 3.0*sqrt((float(i)+0.5)/64.0);
    float angle = float(i)*2.39996323;
    vec2 offset = vec2(cos(angle), sin(angle))*radius*uGlowRadius*inputSize.zw;
    vec2 uv = clamp(vTextureCoord+offset, inputClamp.xy, inputClamp.zw);
    float weight = exp(-0.5*radius*radius);
    bloom += emission(texture2D(uSampler, uv))*weight;
    weightSum += weight;
  }
  bloom *= uGlowStrength/weightSum;
  float peak = max(bloom.r, max(bloom.g, bloom.b));
  float haloAlpha = min(peak, 1.0);
  vec3 halo = bloom/max(peak, 1.0);
  // Normal-alpha compositing keeps the chain legible on pale maps. The
  // sharp surface covers the halo beneath it, retaining link and spike edges.
  gl_FragColor = vec4(sharp+halo*(1.0-data.a), data.a+haloAlpha*(1.0-data.a));
}
`;

export class ChainGlowBeamEffect extends ShaderBeamEffect {
  async create() {
    if (this.destroyed || this.root) return this;
    try {
      await super.create();
      if (this.destroyed || !this.root) return this;
      const { uColor, uMetalColor, uDemonic } = this.meshes[0].shader.uniforms;
      const strength = Number(this.config.glowStrength);
      this.glowStrength = Number.isFinite(strength) ? Math.min(4, Math.max(0, strength)) : 1.5;
      const radius = Number(this.config.glowRadius);
      this.glowRadius = Number.isFinite(radius) ? Math.min(0.5, Math.max(0.02, radius)) : 0.12;
      this.glowFilter = new PIXI.Filter(undefined, chainGlowFragment, {
        uColor, uMetalColor, uDemonic, uGlowStrength: this.glowStrength, uGlowRadius: 1
      });
      this.glowFilter.blendMode = PIXI.BLEND_MODES.NORMAL;
      // One filter sees the complete path, so bloom crosses segment joins.
      // The material channels are premultiplied and composite normally where
      // segment rectangles overlap; empty pixels never erase another segment.
      this.root.filters = [this.glowFilter];
      this.update();
      return this;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  update() {
    super.update();
    if (this.destroyed) return;
    if (this.glowFilter) {
      const radius = Number(this.config.width)*this.glowRadius*canvas.stage.scale.x;
      this.glowFilter.uniforms.uGlowRadius = radius;
      this.glowFilter.padding = this.glowStrength > 0 ? Math.ceil(radius*3)+1 : 0;
    }
  }

  destroy() {
    if (this.root) this.root.filters = null;
    this.glowFilter?.destroy();
    this.glowFilter = null;
    super.destroy();
  }
}
