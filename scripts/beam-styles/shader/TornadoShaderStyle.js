/**
 * Adapted from https://www.shadertoy.com/view/Mt3fWS (source supplied by the user).
 * License: Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported.
 * https://creativecommons.org/licenses/by-nc-sa/3.0/
 * The reference's four-octave fBm is credited to Inigo Quilez (iq/2013).
 * Changes: beam-local orthographic volume, cumulative path coordinates, procedural
 * 3D noise instead of iChannel0, configurable colors and premultiplied transparency.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  { key: "speed", uniform: "uSpeed", default: 1, min: 0, max: 4, step: 0.1 },
  { key: "rotationSpeed", uniform: "uRotationSpeed", default: 0.8, min: -3, max: 3, step: 0.1 },
  { key: "twist", uniform: "uTwist", default: 0.63, min: -2, max: 2, step: 0.05 },
  { key: "density", uniform: "uDensity", default: 1, min: 0.1, max: 3, step: 0.1 },
  { key: "turbulence", uniform: "uTurbulence", default: 1, min: 0.2, max: 2, step: 0.1 }
];

const shaderDefinition = {
  name: "shader-tornado",
  blendMode: "normal",
  defaultConfig: {
    color: 0x78909c, alpha: 1,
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
uniform float uRotationSpeed;
uniform float uTwist;
uniform float uDensity;
uniform float uTurbulence;

const mat3 m = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float noiseOffset;

// Quintic interpolation replaces the reference's smoothed 32-cubed noise texture.
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f*f*f*(f*(f*6.0-15.0)+10.0);
  float n = dot(i, vec3(1.0, 157.0, 113.0));
  vec4 a = fract(sin(n+vec4(0.0, 1.0, 157.0, 158.0))*43758.5453);
  vec4 b = fract(sin(n+vec4(113.0, 114.0, 270.0, 271.0))*43758.5453);
  vec4 z = mix(a, b, f.z);
  return mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y);
}

float fbm(vec3 p) {
  float f = 0.5000*noise(p); p = m*p*2.02;
  f += 0.2500*noise(p); p = m*p*2.03;
  f += 0.1250*noise(p); p = m*p*2.01;
  return f+0.0625*noise(p);
}

float map(vec3 p) {
  float radius = length(p.xz);
  if (radius >= 6.0) return 0.0;
  float height = max(p.y, 0.75);
  float axial = p.y+noiseOffset;
  float angle = uTwist*axial+uTime*uSpeed*uRotationSpeed;
  vec2 rotated = mat2(cos(angle), -sin(angle), sin(angle), cos(angle))*p.xz;
  vec3 q = vec3(rotated.x, axial-uTime*uSpeed, rotated.y);
  float n = fbm(q*1.28);
  float coreRadius = 2.0/height;
  float core = 1.0-smoothstep(coreRadius, coreRadius+3.25*n*uTurbulence, radius);
  float rimRadius = 8.0/height;
  float rim = smoothstep(rimRadius, rimRadius+1.0, radius)
    -smoothstep(rimRadius+1.0, rimRadius+2.0, radius);
  rim = clamp(rim-smoothstep(rimRadius, rimRadius+2.0*n*uTurbulence, radius), 0.0, 1.0)
    *clamp(0.07*height, 0.0, 1.0);
  // All density vanishes before the quad boundary, including the peripheral wisps.
  return 3.5*uDensity*clamp(core+rim, 0.0, 1.0)*(1.0-smoothstep(5.5, 6.0, radius));
}

float lightMarch(vec3 ro, vec3 lightPos) {
  vec3 delta = lightPos-ro;
  float distanceToLight = length(delta);
  vec3 stepVector = delta/4.0;
  float sum = 0.0;
  for (int i=0; i<4; i++) sum += map(ro+(float(i)+0.5)*stepVector);
  return exp(-distanceToLight*sum/4.0);
}

void main(void) {
  float along = uSegmentStartDistance+vUv.x*uSegmentLength;
  float progress = clamp(along/max(uTotalPathLength, 0.001), 0.0, 1.0);
  // Rotate the reference's vertical axis into the beam. The source is the narrow
  // end; the inverse-height funnel broadens continuously towards the endpoint.
  float height = mix(12.0, 2.0, progress);
  float across = (vUv.y-0.5)*12.0;
  float halfDepth = sqrt(max(0.0, 36.0-across*across));
  float stepLength = 2.0*halfDepth/35.0;
  // Noise advances in physical beam units, so a reflection never restarts it.
  noiseOffset = 12.0-along*8.0/uBeamWidth-height;
  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  for (int i=0; i<35; i++) {
    vec3 samplePos = vec3(across, height, -halfDepth+(float(i)+0.5)*stepLength);
    float density = map(samplePos);
    if (density < 0.001) continue;
    float opacity = 1.0-exp(-density*stepLength);
    vec3 lightPos1 = vec3(-5.0, height+1.5, -5.0);
    vec3 lightPos2 = vec3(-5.0, height-1.5, 5.0);
    float light1 = 20.0*lightMarch(samplePos, lightPos1)
      /pow(length(lightPos1-samplePos)+1.0, 2.0);
    float light2 = 20.0*lightMarch(samplePos, lightPos2)
      /pow(length(lightPos2-samplePos)+1.0, 2.0);
    // Shadowed matter remains dark even when both user colors are white.
    vec3 sampleColor = min(vec3(1.0), uColor*(0.10+1.8*light1)+uDetailColor*(1.8*light2));
    color += transmittance*opacity*sampleColor;
    transmittance *= 1.0-opacity;
    if (transmittance < 0.015) break;
  }
  float coverage = 1.0-transmittance;
  float cap = max(0.001, min(uBeamWidth*0.15, uTotalPathLength*0.05));
  float ends = smoothstep(0.0, cap, along)*smoothstep(0.0, cap, uTotalPathLength-along);
  // color is already premultiplied by integrated coverage.
  fragmentColor = vec4(color*ends*uAlpha, coverage*ends*uAlpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color = colorToVec3(config.color ?? this.defaultConfig.color);
    return {
      uTime: 0,
      uColor: new Float32Array(color),
      uDetailColor: new Float32Array(config.detailColorHex
        ? colorToVec3(config.detailColorHex) : color.map(c => c*0.4+0.6)),
      uAlpha: clampNumber(config.alpha, 0, 1, 1),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform, clampNumber(config[p.key], p.min, p.max, p.default)]))
    };
  }
};

export class TornadoShaderStyle extends ShaderBeamStyle {
  static id = "shader-tornado";
  static label = "Tornado Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.Tornado.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.Tornado.${p.key}`,
    hint: `foundry-beams.Tornado.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
