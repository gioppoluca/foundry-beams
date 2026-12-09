/**
 * Procedural lightning shader definition.
 *
 * ShaderBeamEffect owns geometry, PIXI meshes, and ticker updates.
 * This file owns only GLSL and uniforms.
 */
const shaderDefinition = {
  name: "lightning",

  defaultConfig: {
    color: 0x66ccff,
    alpha: 0.9,
    coreWidth: 0.035,
    glowWidth: 0.28,
    jitter: 0.24,
    segmentCount: 18.0,
    segmentLength: 120.0,
    flickerSpeed: 12.0,
    branchIntensity: 0.85,
    branchWidth: 0.04,
    branchLengthPower: 1.2
  },

  defaultBaseLine: {
    enabled: false,
    color: 0x66ccff,
    alpha: 0.9,
    width: 12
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
uniform float uJitter;
uniform float uSegmentCount;
uniform float uFlickerSpeed;
uniform float uBranchIntensity;
uniform float uBranchWidth;
uniform float uBranchLengthPower;

float hash(float n) {
  return fract(sin(n) * 43758.5453123);
}

float lineCenter(
  vec2 uv,
  float seed,
  float cellOffset,
  float verticalOffset,
  float cells,
  float jitter,
  out float centerOut,
  out float cellOut,
  out float localOut
) {
  float tick = floor(uTime * uFlickerSpeed + seed);
  float scaledX = uv.x * cells + cellOffset;

  float cell = floor(scaledX);
  float local = fract(scaledX);

  float a = hash(cell + tick * 31.7 + seed * 17.13) - 0.5;
  float b = hash(cell + 1.0 + tick * 31.7 + seed * 17.13) - 0.5;

  float jagged = mix(a, b, local) * jitter;
  float center = clamp(0.5 + verticalOffset + jagged, 0.08, 0.92);

  centerOut = center;
  cellOut = cell;
  localOut = local;

  return abs(uv.y - center);
}

float branchShape(
  vec2 uv,
  float center,
  float cell,
  float local,
  float seed,
  float intensityScale
) {
  float tick = floor(uTime * max(uFlickerSpeed * 0.85, 1.0) + seed);

  float branchSeed = hash(cell * 9.17 + tick * 13.1 + seed * 3.7);
  float branchMask = step(0.58, branchSeed);

  float branchDirection = sign(hash(cell * 4.11 + tick * 2.3 + seed * 5.1) - 0.5);
  float slope = mix(0.13, 0.48, hash(cell * 11.71 + seed * 19.3));
  float reach = mix(0.75, 1.25, hash(cell * 6.37 + seed * 23.9));

  float branchLength = pow(max(0.0, 1.0 - local * reach), uBranchLengthPower);
  float branchCenter = center + branchDirection * local * slope;
  float branchDistance = abs(uv.y - branchCenter);

  float branch = 1.0 - smoothstep(0.0, uBranchWidth, branchDistance);

  return branch * branchMask * branchLength * uBranchIntensity * intensityScale;
}

void main(void) {
  float cells = max(2.0, uSegmentCount);
  float tick = floor(uTime * uFlickerSpeed);

  float centerMain;
  float cellMain;
  float localMain;

  float distMain = lineCenter(
    vUv,
    0.0,
    0.0,
    0.0,
    cells,
    uJitter,
    centerMain,
    cellMain,
    localMain
  );

  float centerA;
  float cellA;
  float localA;

  float distA = lineCenter(
    vUv,
    13.0,
    0.31,
    -0.18,
    max(2.0, cells - 2.0),
    uJitter * 0.72,
    centerA,
    cellA,
    localA
  );

  float centerB;
  float cellB;
  float localB;

  float distB = lineCenter(
    vUv,
    37.0,
    0.67,
    0.17,
    cells + 3.0,
    uJitter * 0.68,
    centerB,
    cellB,
    localB
  );

  // Fine white cores.
  float coreMain = 1.0 - smoothstep(0.0, uCoreWidth, distMain);
  float coreA = 1.0 - smoothstep(0.0, uCoreWidth * 0.82, distA);
  float coreB = 1.0 - smoothstep(0.0, uCoreWidth * 0.78, distB);

  // Soft colored glow. Main glow is not too strong, to avoid a uniform tube.
  float glowMain = 1.0 - smoothstep(uCoreWidth * 1.5, uGlowWidth, distMain);
  float glowA = 1.0 - smoothstep(uCoreWidth * 1.4, uGlowWidth * 0.72, distA);
  float glowB = 1.0 - smoothstep(uCoreWidth * 1.4, uGlowWidth * 0.70, distB);

  // Secondary bolts are always present, but slightly flickering.
  float pulseA = 0.58 + 0.42 * hash(tick * 2.17 + 13.0);
  float pulseB = 0.54 + 0.46 * hash(tick * 2.71 + 37.0);

  coreA *= pulseA;
  glowA *= pulseA;
  coreB *= pulseB;
  glowB *= pulseB;

  float branchMain = branchShape(vUv, centerMain, cellMain, localMain, 1.0, 0.85);
  float branchA = branchShape(vUv, centerA, cellA, localA, 13.0, 0.68) * pulseA;
  float branchB = branchShape(vUv, centerB, cellB, localB, 37.0, 0.62) * pulseB;

  float edgeFade =
    smoothstep(0.0, 0.045, vUv.x) *
    (1.0 - smoothstep(0.965, 1.0, vUv.x));

  float microFlicker = 0.82 + 0.18 * hash(floor(vUv.x * cells) + tick * 5.37);

  // Keep the main bolt central and thin.
  float whiteCore =
    coreMain * 1.70 +
    coreA * 1.25 +
    coreB * 1.15;

  // Glow is softer and less opaque.
  float coloredGlow =
    glowMain * 0.42 +
    glowA * 0.34 +
    glowB * 0.32;

  float whiteBranch =
    branchMain * 1.35 +
    branchA * 1.25 +
    branchB * 1.20;

  float alpha = clamp(
    (whiteCore * 0.78 + coloredGlow * 0.34 + whiteBranch * 0.72) *
    edgeFade *
    microFlicker *
    uAlpha,
    0.0,
    1.0
  );

  if (alpha < 0.01) discard;

  vec3 color =
    vec3(1.0) * whiteCore +
    uColor * coloredGlow +
    vec3(1.0) * whiteBranch;

  float normalizer = max(whiteCore + coloredGlow + whiteBranch, 1.0);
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
      uCoreWidth: clampNumber(config.coreWidth, 0.005, 0.25, this.defaultConfig.coreWidth),
      uGlowWidth: clampNumber(config.glowWidth, 0.03, 0.5, this.defaultConfig.glowWidth),
      uJitter: clampNumber(config.jitter, 0.0, 0.42, this.defaultConfig.jitter),
      uSegmentCount: clampNumber(config.segmentCount, 2.0, 80.0, this.defaultConfig.segmentCount),
      uSegmentLength: clampNumber(config.segmentLength, 20.0, 300.0, this.defaultConfig.segmentLength),
      uFlickerSpeed: clampNumber(config.flickerSpeed, 0.0, 40.0, this.defaultConfig.flickerSpeed),
      uBranchIntensity: clampNumber(config.branchIntensity, 0.0, 1.5, this.defaultConfig.branchIntensity),
      uBranchWidth: clampNumber(config.branchWidth, 0.005, 0.16, this.defaultConfig.branchWidth),
      uBranchLengthPower: clampNumber(config.branchLengthPower, 0.2, 4.0, this.defaultConfig.branchLengthPower)
    };
  }
};

import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";

export class LightningShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Lightning Shader";
  static shaderDefinition = shaderDefinition;
}