import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

// One parameter table supplies preset values, editor bounds and GPU bounds.
// Distances are canvas pixels; they do not depend on the current path length.
const PARAMETERS = [
  { key: "waveLength", uniform: "uWaveLength", default: 120, min: 24, max: 600, step: 1,
    label: "WaveLength", hint: "WaveLengthHint" },
  { key: "speed", uniform: "uSpeed", default: 90, min: -400, max: 400, step: 5,
    label: "Speed", hint: "SpeedHint" },
  { key: "compression", uniform: "uCompression", default: 0.65, min: 0, max: 0.85, step: 0.05,
    label: "Compression", hint: "CompressionHint" },
  { key: "contrast", uniform: "uContrast", default: 0.7, min: 0, max: 0.95, step: 0.05,
    label: "Contrast", hint: "ContrastHint" },
  { key: "cellSize", uniform: "uCellSize", default: 8, min: 3, max: 64, step: 1,
    label: "CellSize", hint: "CellSizeHint" },
  { key: "lineWidth", uniform: "uLineWidth", default: 0.65, min: 0.25, max: 3, step: 0.05,
    label: "LineWidth", hint: "LineWidthHint" }
];

/** A continuous diamond lattice with a travelling, hue-preserving compression wave. */
const shaderDefinition = {
  name: "shader-tech-wave",
  // Alpha compositing keeps the darker parts readable on light map artwork.
  // This is a material choice, not a world setting or a particle-engine option.
  blendMode: "normal",
  defaultConfig: {
    color: 0x66ccff,
    alpha: 0.98,
    ...Object.fromEntries(PARAMETERS.map(parameter => [parameter.key, parameter.default]))
  },
  defaultBaseLine: { enabled: false },

  // WebGL 2 provides screen derivatives in GLSL 3.00. An explicit version also
  // keeps PIXI from inserting precision declarations before the shader header.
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
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uWaveLength;
uniform float uSpeed;
uniform float uCompression;
uniform float uContrast;
uniform float uCellSize;
uniform float uLineWidth;

const float TAU = 6.28318530718;
const float SQRT_TWO = 1.41421356237;

// Derivatives soften subpixel lines at the actual display scale. Fade the
// lattice when cells become too small to resolve instead of producing moire.
float lattice(vec2 coordinates) {
  vec2 grid = vec2(coordinates.x + coordinates.y,
                   coordinates.x - coordinates.y) / (uCellSize * SQRT_TWO);
  vec2 distanceToLine = abs(fract(grid + 0.5) - 0.5);
  vec2 footprint = max(fwidth(grid), vec2(0.0001));
  float halfStroke = 0.5 * uLineWidth / uCellSize;
  vec2 lines = 1.0 - smoothstep(vec2(halfStroke) - footprint * 0.65,
                              vec2(halfStroke) + footprint * 0.65, distanceToLine);
  float detail = 1.0 - smoothstep(0.35, 0.75, max(footprint.x, footprint.y));
  return max(lines.x, lines.y) * detail;
}

void main(void) {
  // Accumulated distance, not per-segment UV, carries the phase through mirrors.
  float distanceAlongPath = uSegmentStartDistance + vUv.x * uSegmentLength;
  float acrossPath = (vUv.y - 0.5) * uBeamWidth;
  float phase = TAU * (distanceAlongPath - uTime * uSpeed) / uWaveLength;
  float compressionPhase = cos(phase);

  // d(warpedDistance)/ds = 1 + compression*cos(phase). Keeping compression
  // below one makes the mapping monotonic: cells compress without folding.
  float warpedDistance = distanceAlongPath
    + uCompression * uWaveLength / TAU * sin(phase);
  float mesh = lattice(vec2(warpedDistance, acrossPath));
  float crest = pow(0.5 + 0.5 * compressionPhase, 5.0);
  float brightness = 1.0 - uContrast * (0.5 - 0.5 * compressionPhase);

  // Retain coverage for a one-pixel beam whose sample falls on the quad edge.
  float edgeSoftness = min(0.25, fwidth(vUv.y));
  float edge = 1.0 - smoothstep(0.78, 1.0 + edgeSoftness, abs(vUv.y * 2.0 - 1.0));
  float capLength = max(0.001, min(6.0, uTotalPathLength * 0.05));
  float ends = smoothstep(0.0, capLength, distanceAlongPath)
    * smoothstep(0.0, capLength, uTotalPathLength - distanceAlongPath);
  float alpha = uAlpha * edge * ends * (0.20 + 0.55 * mesh + 0.20 * uContrast * crest);

  // Every visible component scales the same RGB vector. No white core or
  // secondary tint is introduced. Output is premultiplied for PIXI NORMAL.
  vec3 color = uColor * brightness;
  fragmentColor = vec4(color * alpha, alpha);
}
`,

  /** Resolve bounded material uniforms; the shared effect fills path metrics. */
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const uniforms = {
      uTime: 0,
      uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uAlpha: clampNumber(config.alpha, 0, 1, this.defaultConfig.alpha),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0,
      uSegmentLength: 1,
      uTotalPathLength: 1
    };
    for (const parameter of PARAMETERS) {
      uniforms[parameter.uniform] = clampNumber(config[parameter.key], parameter.min, parameter.max, parameter.default);
    }
    return uniforms;
  }
};

/** Material-only definition; geometry, primary attachment and time belong to the shared renderer. */
export class TechWaveShaderStyle extends ShaderBeamStyle {
  static id = "shader-tech-wave";
  static label = "Tech Wave Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static editorLabel = "foundry-beams.TechWave.Title";
  static editorNumbers = PARAMETERS.map(parameter => ({
    path: `shader.${parameter.key}`,
    label: `foundry-beams.TechWave.${parameter.label}`,
    hint: `foundry-beams.TechWave.${parameter.hint}`,
    min: parameter.min, max: parameter.max, step: parameter.step
  }));
}
