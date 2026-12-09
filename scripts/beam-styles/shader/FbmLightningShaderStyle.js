/**
 * FBM lightning shader definition.
 *
 * ShaderBeamEffect owns geometry, PIXI meshes, and ticker updates.
 * This file owns only GLSL and uniforms.
 */
const shaderDefinition = {
  name: "fbm-lightning",

  defaultConfig: {
    color: 0x77ddff,
    alpha: 0.92,
    coreWidth: 0.026,
    glowWidth: 0.56,
    fbmFrequency: 0.010,
    fbmAmplitude: 0.58,
    fbmSpeed: 2.8,
    fbmLacunarity: 2.05,
    fbmGain: 0.64,
    warpStrength: 2.25,
    segmentLength: 120.0,
    flickerSpeed: 18.0
  },

  defaultBaseLine: {
    enabled: false,
    color: 0x77ddff,
    alpha: 0.92,
    width: 34
  },

  vertexShader: `
attribute vec2 aVertexPosition;
attribute vec2 aUv;

uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;

varying vec2 vUv;

void main(void) {
  vUv = aUv;
  vec3 position = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,

  fragmentShader: `
precision mediump float;

varying vec2 vUv;

uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uCoreWidth;
uniform float uGlowWidth;
uniform float uFbmFrequency;
uniform float uFbmAmplitude;
uniform float uFbmSpeed;
uniform float uFbmLacunarity;
uniform float uFbmGain;
uniform float uWarpStrength;
uniform float uFlickerSpeed;

uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash12(i + vec2(0.0, 0.0));
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  float total = 0.0;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  value += amplitude * valueNoise(p);
  total += amplitude;

  return value / total;
}

float ridgedFbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.55;
  float total = 0.0;

  float n = 1.0 - abs(2.0 * valueNoise(p) - 1.0);
  value += amplitude * n;
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  n = 1.0 - abs(2.0 * valueNoise(p) - 1.0);
  value += amplitude * n;
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  n = 1.0 - abs(2.0 * valueNoise(p) - 1.0);
  value += amplitude * n;
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  n = 1.0 - abs(2.0 * valueNoise(p) - 1.0);
  value += amplitude * n;
  total += amplitude;
  p *= uFbmLacunarity;
  amplitude *= uFbmGain;

  n = 1.0 - abs(2.0 * valueNoise(p) - 1.0);
  value += amplitude * n;
  total += amplitude;

  return value / total;
}

float pathX() {
  return clamp(
    (uSegmentStartDistance + vUv.x * uSegmentLength) / max(1.0, uTotalPathLength),
    0.0,
    1.0
  );
}

float pathDistance() {
  return uSegmentStartDistance + vUv.x * uSegmentLength;
}

vec2 fbmWarp(vec2 p, float seed) {
  float t = uTime * uFbmSpeed;
  return vec2(
    fbm(p + vec2(seed + 11.7, t * 0.37)),
    fbm(p + vec2(seed + 29.1, -t * 0.41))
  ) - 0.5;
}

float traceDistance(float worldX, float y, float seed, float yOffset, float frequency, float amplitude, out float centerOut) {
  float t = uTime * uFbmSpeed;

  vec2 macroP = vec2(worldX * frequency + seed, t * 0.18 + seed);
  vec2 bendP = vec2(worldX * frequency * 2.2 + seed, t * 0.55 + seed);
  vec2 kinkP = vec2(worldX * frequency * 7.5 + seed, t * 1.15 + seed);

  vec2 macroWarp = fbmWarp(macroP * 0.75, seed) * uWarpStrength;

  float macroBends = fbm(macroP + macroWarp * 0.65);
  float wideBends = fbm(bendP + macroWarp * 1.35 + vec2(seed * 0.31, 7.7));
  float sharpKinks = ridgedFbm(kinkP + macroWarp * 3.25 + vec2(3.7, -1.9));

  sharpKinks = pow(clamp(sharpKinks, 0.0, 1.0), 1.24);

  float snapTick = floor(uTime * uFlickerSpeed);
  float snapCell = floor(worldX * frequency * 2.8);
  float snap = hash12(vec2(snapCell + seed * 13.0, snapTick + seed)) - 0.5;

  float displacement =
    (macroBends - 0.5) * 1.75 +
    (wideBends - 0.5) * 1.10 +
    (sharpKinks - 0.5) * 0.48 +
    snap * 0.18;

  float center = clamp(0.5 + yOffset + displacement * amplitude, 0.025, 0.975);
  centerOut = center;
  return abs(y - center);
}

void main(void) {
  float x = pathX();
  float worldX = pathDistance();
  float y = vUv.y;

  float centerMain;
  float centerA;
  float centerB;

  float distMain = traceDistance(worldX, y, 0.0, 0.0, uFbmFrequency, uFbmAmplitude, centerMain);
  float distA = traceDistance(worldX, y, 17.0, -0.30, uFbmFrequency * 0.82, uFbmAmplitude * 0.78, centerA);
  float distB = traceDistance(worldX, y, 41.0, 0.31, uFbmFrequency * 0.93, uFbmAmplitude * 0.74, centerB);

  float tick = floor(uTime * uFlickerSpeed);
  float pulseMain = 0.78 + 0.22 * hash12(vec2(tick, 1.0));
  float pulseA = 0.50 + 0.50 * hash12(vec2(tick, 17.0));
  float pulseB = 0.48 + 0.52 * hash12(vec2(tick, 41.0));

  float energy = 0.62 + 0.38 * ridgedFbm(vec2(worldX * uFbmFrequency * 8.0, uTime * uFbmSpeed * 1.7));

  float coreMain = (1.0 - smoothstep(0.0, uCoreWidth, distMain)) * pulseMain * energy;
  float coreA = (1.0 - smoothstep(0.0, uCoreWidth * 0.78, distA)) * pulseA * energy;
  float coreB = (1.0 - smoothstep(0.0, uCoreWidth * 0.74, distB)) * pulseB * energy;

  float glowMain = (1.0 - smoothstep(uCoreWidth * 1.5, uGlowWidth, distMain)) * pulseMain;
  float glowA = (1.0 - smoothstep(uCoreWidth * 1.4, uGlowWidth * 0.68, distA)) * pulseA;
  float glowB = (1.0 - smoothstep(uCoreWidth * 1.4, uGlowWidth * 0.66, distB)) * pulseB;

  float whiteCore = coreMain * 1.95 + coreA * 1.25 + coreB * 1.18;
  float coloredGlow = glowMain * 0.36 + glowA * 0.28 + glowB * 0.26;

  float pathEndFade =
    smoothstep(0.0, 0.012, x) *
    (1.0 - smoothstep(0.988, 1.0, x));

  float alpha = clamp(
    (whiteCore * 0.86 + coloredGlow * 0.34) * pathEndFade * uAlpha,
    0.0,
    1.0
  );

  if (alpha < 0.01) discard;

  vec3 color = vec3(1.0) * whiteCore + uColor * coloredGlow;
  float normalizer = max(whiteCore + coloredGlow, 1.0);
  color = color / normalizer;

  gl_FragColor = vec4(color * alpha, alpha);
}
`,

  /**
   * Translate resolved material values into bounded GLSL uniforms for this concrete shader.
   * Path-length uniforms are filled by ShaderBeamEffect after segment geometry is known.
   */
  buildUniforms(config, helpers) {
    const { colorToVec3, clampNumber } = helpers;

    return {
      uTime: 0,
      uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uAlpha: clampNumber(config.alpha, 0.05, 1.0, this.defaultConfig.alpha),
      uCoreWidth: clampNumber(config.coreWidth, 0.005, 0.18, this.defaultConfig.coreWidth),
      uGlowWidth: clampNumber(config.glowWidth, 0.03, 0.75, this.defaultConfig.glowWidth),
      uFbmFrequency: clampNumber(config.fbmFrequency, 0.001, 0.08, this.defaultConfig.fbmFrequency),
      uFbmAmplitude: clampNumber(config.fbmAmplitude, 0.0, 0.70, this.defaultConfig.fbmAmplitude),
      uFbmSpeed: clampNumber(config.fbmSpeed, 0.0, 12.0, this.defaultConfig.fbmSpeed),
      uFbmLacunarity: clampNumber(config.fbmLacunarity, 1.25, 3.5, this.defaultConfig.fbmLacunarity),
      uFbmGain: clampNumber(config.fbmGain, 0.25, 0.8, this.defaultConfig.fbmGain),
      uWarpStrength: clampNumber(config.warpStrength, 0.0, 3.0, this.defaultConfig.warpStrength),
      uFlickerSpeed: clampNumber(config.flickerSpeed, 0.0, 45.0, this.defaultConfig.flickerSpeed),
      uSegmentStartDistance: 0,
      uSegmentLength: 1,
      uTotalPathLength: 1
    };
  }
};

import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";

export class FbmLightningShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "FBM Lightning Shader";
  static shaderDefinition = shaderDefinition;
}
