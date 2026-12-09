/**
 * Adapted from the user-supplied port of Humus' Electro demo:
 * http://humus.name/index.php?page=3D&ID=35
 * Simplex noise by Nikita Miropolskiy:
 * https://www.shadertoy.com/view/XsX3zB
 * Licensed under Creative Commons Attribution-NonCommercial-ShareAlike 3.0
 * Unported: https://creativecommons.org/licenses/by-nc-sa/3.0/
 * This derivative uses the same license. Changes: cumulative beam coordinates,
 * configurable colors, pixel coverage sampling and transparent compositing.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  { key: "speed", uniform: "uSpeed", default: 1, min: 0, max: 4, step: 0.1 },
  { key: "noiseScale", uniform: "uNoiseScale", default: 320, min: 32, max: 1200, step: 8 },
  { key: "amplitude", uniform: "uAmplitude", default: 1, min: 0, max: 3, step: 0.1 },
  { key: "glowFalloff", uniform: "uGlowFalloff", default: 0.2, min: 0.08, max: 0.6, step: 0.01 }
];

const shaderDefinition = {
  name: "shader-electro",
  blendMode: "normal",
  defaultConfig: {
    color: 0xd47aff, alpha: 1,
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
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uSpeed;
uniform float uNoiseScale;
uniform float uAmplitude;
uniform float uGlowFalloff;

// Simplex noise by Nikita Miropolskiy, https://www.shadertoy.com/view/XsX3zB.
vec3 random3(vec3 c) {
  float j = 4096.0*sin(dot(c, vec3(17.0, 59.4, 15.0)));
  vec3 r;
  r.z = fract(512.0*j);
  j *= 0.125;
  r.x = fract(512.0*j);
  j *= 0.125;
  r.y = fract(512.0*j);
  return r-0.5;
}

const float F3 = 0.3333333;
const float G3 = 0.1666667;

float simplex3d(vec3 p) {
  vec3 s = floor(p+dot(p, vec3(F3)));
  vec3 x = p-s+dot(s, vec3(G3));
  vec3 e = step(vec3(0.0), x-x.yzx);
  vec3 i1 = e*(1.0-e.zxy);
  vec3 i2 = 1.0-e.zxy*(1.0-e);
  vec3 x1 = x-i1+G3;
  vec3 x2 = x-i2+2.0*G3;
  vec3 x3 = x-1.0+3.0*G3;
  vec4 w = vec4(dot(x, x), dot(x1, x1), dot(x2, x2), dot(x3, x3));
  w = max(0.6-w, 0.0);
  vec4 d = vec4(dot(random3(s), x), dot(random3(s+i1), x1),
    dot(random3(s+i2), x2), dot(random3(s+1.0), x3));
  w *= w;
  w *= w;
  return dot(d*w, vec4(52.0));
}

float noise(vec3 p) {
  return 0.5333333*simplex3d(p)
    +0.2666667*simplex3d(2.0*p)
    +0.1333333*simplex3d(4.0*p)
    +0.0666667*simplex3d(8.0*p);
}

void main(void) {
  float along = uSegmentStartDistance+vUv.x*uSegmentLength;
  float across = vUv.y*2.0-1.0;
  vec2 p = vec2(along, across*uBeamWidth*0.5)/uNoiseScale;
  vec3 p3 = vec3(p, uTime*uSpeed*0.4);
  float intensity = noise(p3*12.0+12.0);
  float pathX = along/max(uTotalPathLength, 0.001)*2.0-1.0;
  // The reference's parabolic envelope anchors the discharge at both ends of
  // the complete path; a reflection does not restart either envelope or noise.
  float taper = clamp(-pathX*pathX*0.16+0.15, 0.0, 1.0);
  float signedDistance = across-intensity*taper*uAmplitude;
  float pixel = max(fwidth(signedDistance), 0.0001);
  vec4 sum = vec4(0.0);
  for (int i=0; i<4; i++) {
    float y = abs(signedDistance+(float(i)-1.5)*pixel*0.25);
    float g = pow(y, uGlowFalloff);
    float profile = max(1.0-g, 0.0);
    profile *= profile;
    profile *= profile;
    // Same fourth-power glow as Electro. Color and opacity replace the
    // reference's opaque black background and clipped HDR color constants.
    float energy = profile*10.0;
    float alpha = min(energy, 1.0);
    vec3 color = mix(uColor, uDetailColor, smoothstep(0.35, 2.0, energy));
    sum += vec4(color*alpha, alpha);
  }
  float cap = max(0.001, min(uBeamWidth*0.12, uTotalPathLength*0.02));
  float ends = smoothstep(0.0, cap, along)*smoothstep(0.0, cap, uTotalPathLength-along);
  float edge = 1.0-smoothstep(0.88, 1.0, abs(across));
  fragmentColor = sum*0.25*ends*edge*uAlpha;
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color = colorToVec3(config.color ?? this.defaultConfig.color);
    return {
      uTime: 0,
      uColor: new Float32Array(color),
      uDetailColor: new Float32Array(config.detailColorHex
        ? colorToVec3(config.detailColorHex) : color.map(c => c*0.2+0.8)),
      uAlpha: clampNumber(config.alpha, 0, 1, 1),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform, clampNumber(config[p.key], p.min, p.max, p.default)]))
    };
  }
};

export class ElectroShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Electro Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.Electro.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.Electro.${p.key}`,
    hint: `foundry-beams.Electro.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
