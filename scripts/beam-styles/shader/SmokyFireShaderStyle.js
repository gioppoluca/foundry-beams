/**
 * Adapted from the user-supplied wall-of-fire shader and iChannel0 texture.
 * Retains the five/three-octave texture fBm, opposing lateral flow, distortion
 * and thermal bands. Adds cumulative beam coordinates and transparent smoke.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { ShaderBeamEffect } from "../../rendering/shader/ShaderBeamEffect.js";
import { resolveTexture } from "../../rendering/particle/textures.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const NOISE_TEXTURE = "modules/foundry-beams/assets/shaders/smoky-fire-noise.webp";
const PARAMETERS = [
  { key: "speed", uniform: "uSpeed", default: 1, min: 0, max: 4, step: 0.1 },
  { key: "flameScale", uniform: "uFlameScale", default: 96, min: 16, max: 320, step: 4 },
  { key: "turbulence", uniform: "uTurbulence", default: 1, min: 0, max: 3, step: 0.1 },
  { key: "smokeOpacity", uniform: "uSmokeOpacity", default: 0.7, min: 0, max: 1, step: 0.05 }
];

const shaderDefinition = {
  name: "shader-smoky-fire",
  blendMode: "normal",
  defaultConfig: {
    color: 0xff9a26, alpha: 1,
    ...Object.fromEntries(PARAMETERS.map(p => [p.key, p.default]))
  },
  defaultBaseLine: { enabled: false },
  vertexShader: `
#version 300 es
precision highp float;
in vec2 aVertexPosition;
in vec2 aUv;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
out vec2 vUv;
void main(void) {
  vUv = aUv;
  vec3 position = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
  fragmentShader: `
#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragmentColor;
uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uSpeed;
uniform float uFlameScale;
uniform float uTurbulence;
uniform float uSmokeOpacity;

float fbm(vec2 at) {
  float s = sin(0.45), c = cos(0.45);
  mat2 r = mat2(vec2(s, c), vec2(-c, s));
  float f = 0.0, amp = 1.0;
  for (int i=0; i<5; i++) {
    // Explicit wrapping also supports the supplied non-power-of-two image.
    f += amp*texture(uNoise, fract(at)).r;
    at = r*(at*2.0);
    amp *= 0.5;
  }
  return f;
}

float fbm_lowres(vec2 at) {
  float s = sin(0.45), c = cos(0.45);
  mat2 r = mat2(vec2(s, c), vec2(-c, s));
  float f = 0.0, amp = 1.0;
  for (int i=0; i<3; i++) {
    f += amp*texture(uNoise, fract(at)).r;
    at = r*(at*2.0);
    amp *= 0.6;
  }
  return f;
}

void main(void) {
  float along = uSegmentStartDistance+vUv.x*uSegmentLength;
  // The full envelope includes smoke. Both flanks flow away from the hot axis.
  vec2 uv = vec2(along/uFlameScale*2.5, (vUv.y-0.5)*3.0);
  uv.x += sin((uv.y+0.5)*14.0)*0.01;
  float time = uTime*uSpeed;
  vec2 off = vec2(0.004, -0.04)*time*sign(uv.y);
  float distX = fbm_lowres(uv*0.05+time*0.01);
  float distY = fbm_lowres(uv*0.05+time*0.01+50.0);
  vec2 distortion = (vec2(distX, distY*0.7)-0.5)*0.005*uTurbulence;
  float bottom = pow(abs(1.0-uv.y), 1.3);
  float f = fbm(uv*0.03+off*0.5+distortion*bottom);
  f += fbm(uv*0.03+off)*0.2;
  f = max(f-pow(abs(uv.y), 0.4), 0.0);

  // Clamp powers to avoid undefined negative bases and runaway HDR values.
  float deg0 = min(pow(max(f-0.1, 0.0), 28.0), 1.0);
  float deg1 = min(pow(max(f-0.05, 0.0), 12.0), 1.0);
  float deg2 = min(pow(f, 1.7), 1.0);
  float smoke = max(deg2-deg1, 0.0);
  float warm = max(deg1-deg0, 0.0);
  float core = pow(max(1.0-abs(uv.y), 0.0), 24.0);
  float hot = max(deg0, core);
  float fireAlpha = clamp(warm+hot, 0.0, 1.0);
  vec3 fireColor = (uColor*warm+uDetailColor*hot)/max(warm+hot, 0.0001);
  // Neutral, normally composited smoke remains visible over pale maps and
  // does not inherit the flame tint. The two user colors control the fire.
  float smokeAlpha = clamp(smoke*uSmokeOpacity, 0.0, 1.0);
  vec3 smokeColor = vec3(0.22+0.23*clamp(f, 0.0, 1.0));
  vec3 color = fireColor*fireAlpha+smokeColor*smokeAlpha*(1.0-fireAlpha);
  float alpha = fireAlpha+smokeAlpha*(1.0-fireAlpha);
  float cap = max(0.001, min(uBeamWidth*0.15, uTotalPathLength*0.05));
  float ends = smoothstep(0.0, cap, along)*smoothstep(0.0, cap, uTotalPathLength-along);
  float edge = 1.0-smoothstep(1.15, 1.5, abs(uv.y));
  fragmentColor = vec4(color, alpha)*ends*edge*uAlpha;
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color = colorToVec3(config.color ?? this.defaultConfig.color);
    return {
      uTime: 0, uNoise: PIXI.Texture.EMPTY,
      uColor: new Float32Array(color),
      uDetailColor: new Float32Array(config.detailColorHex
        ? colorToVec3(config.detailColorHex) : color.map(c => c*0.25+0.75)),
      uAlpha: clampNumber(config.alpha, 0, 1, 1),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform, clampNumber(config[p.key], p.min, p.max, p.default)]))
    };
  }
};

/** Load the shared noise before allocating meshes; texture data stays out of Scene config. */
class SmokyFireBeamEffect extends ShaderBeamEffect {
  async create() {
    if (this.destroyed || this.root) return this;
    const texture = await resolveTexture(NOISE_TEXTURE);
    if (this.destroyed) return this;
    this.noiseTexture = texture;
    return super.create();
  }

  update() {
    super.update();
    for (const mesh of this.meshes) mesh.shader.uniforms.uNoise = this.noiseTexture;
  }

  destroy() {
    super.destroy();
    this.noiseTexture = null;
  }
}

export class SmokyFireShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Smoky Wall of Fire Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.SmokyFire.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.SmokyFire.${p.key}`,
    hint: `foundry-beams.SmokyFire.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static createEffect(context) {
    return new SmokyFireBeamEffect({ ...context, styleClass: this });
  }

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
