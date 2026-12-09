import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

/** Mirrored flowing flame turbulence adapted from the supplied fullscreen shader. */
const PARAMETERS = [
  {
    "key": "speed",
    "uniform": "uSpeed",
    "default": 1,
    "min": 0,
    "max": 10,
    "step": 0.1
  },
  {
    "key": "noiseScale",
    "uniform": "uNoiseScale",
    "default": 1,
    "min": 0.2,
    "max": 4,
    "step": 0.1
  },
  {
    "key": "coreWidth",
    "uniform": "uCoreWidth",
    "default": 1.4,
    "min": 0.4,
    "max": 4,
    "step": 0.1
  },
  {
    "key": "brightness",
    "uniform": "uBrightness",
    "default": 1,
    "min": 0.1,
    "max": 3,
    "step": 0.1
  }
];

const shaderDefinition = {
  name: "shader-arcane-flame",
  blendMode: "normal",
  defaultConfig: { color: 0xaa44ff, alpha: 1, ...Object.fromEntries(PARAMETERS.map(p => [p.key, p.default])), useCoreColor: false, coreColorHex: "#ffffff" },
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
uniform float uSpeed;
uniform float uNoiseScale;
uniform float uCoreWidth;
uniform float uBrightness;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform vec3 uCoreColor;
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;

float rand(vec2 n) {
  return fract(sin(dot(n, vec2(12.9898, 12.1414))) * 83758.5453);
}
float noise(vec2 n) {
  const vec2 d = vec2(0.0, 1.0);
  vec2 b = floor(n);
  vec2 f = fract(n);
  return mix(mix(rand(b), rand(b + d.yx), f.x),
             mix(rand(b + d.xy), rand(b + d.yy), f.x), f.y);
}
float fire(vec2 n) {
  return noise(n) + noise(n * 2.1) * 0.6 + noise(n * 5.4) * 0.42;
}
vec3 ramp(float t) {
  // The source has a piecewise color ramp divided by t, not a linear heat blend.
  float safeT = max(t, 0.0001);
  float shoulder = t <= 0.5 ? 1.0 - t * 1.4 : 0.3 * (1.0 - t) * 2.0;
  vec3 base = mix(uDetailColor, uColor, clamp(shoulder, 0.0, 1.0));
  // Add the optional third color to the main-colored core as a highlight.
  base += uCoreColor * (1.0 - smoothstep(0.0, 0.12, t));
  return base * uBrightness / safeT;
}
void main(void) {
  float along = uSegmentStartDistance + vUv.x * uSegmentLength;
  float length = max(uTotalPathLength, 0.001);
  // Distances follow the beam rather than the viewport, including after a bounce.
  vec2 uv = vec2(along / uBeamWidth, vUv.y);
  float t = uTime * uSpeed;
  uv.x += uv.y < 0.5 ? 23.0 + t * 0.35 : -11.0 + t * 0.3;
  uv.y = abs(uv.y - 0.5);
  uv *= vec2(5.0 * uNoiseScale, 5.0 / uCoreWidth);
  float q = fire(uv - t * 0.013) / 2.0;
  // Only r.y contributes to the supplied shader's output.
  float ry = fire(uv + q - t);
  float grad = pow(2.0 * ry * max(0.0, uv.y) + 0.1, 4.0);
  vec3 radiance = ramp(grad);
  radiance /= 1.50 + max(vec3(0.0), radiance);
  float energy = max(radiance.r, max(radiance.g, radiance.b));
  vec3 color = radiance / max(energy, 0.0001);
  float cap = max(0.001, min(uBeamWidth * 0.15, length * 0.02));
  float ends = smoothstep(0.0, cap, along) * smoothstep(0.0, cap, length - along);
  float border = 1.0 - smoothstep(0.82, 1.0, abs(vUv.y * 2.0 - 1.0));
  float alpha = energy * ends * border * uAlpha;
  fragmentColor = vec4(color * alpha, alpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color = config.color ?? this.defaultConfig.color;
    return {
      uTime: 0,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform, clampNumber(config[p.key], p.min, p.max, p.default)])),
      uColor: new Float32Array(colorToVec3(color)),
      uDetailColor: new Float32Array(colorToVec3(config.detailColorHex ?? color)),
      uCoreColor: new Float32Array(config.useCoreColor ? colorToVec3(config.coreColorHex ?? color) : [0, 0, 0]),
      uAlpha: clampNumber(config.alpha, 0, 1, this.defaultConfig.alpha),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1
    };
  }
};

export class ArcaneFlameShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Arcane Flame Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.ArcaneFlame.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.ArcaneFlame.${p.key}`,
    hint: `foundry-beams.ArcaneFlame.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static editorToggles = [{ path: "shader.useCoreColor", label: "foundry-beams.ArcaneFlame.UseCoreColor" }];
  static editorColors = [{ path: "shader.coreColorHex", label: "foundry-beams.ArcaneFlame.CoreColor", hint: "foundry-beams.ArcaneFlame.CoreColorHint" }];

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
