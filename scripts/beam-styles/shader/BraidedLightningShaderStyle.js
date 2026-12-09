import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

/** Four overlapping FBM strands adapted from the supplied fullscreen shader. */
const PARAMETERS = [
  {
    "key": "speed",
    "uniform": "uSpeed",
    "default": 6,
    "min": 0,
    "max": 30,
    "step": 0.5
  },
  {
    "key": "thickness",
    "uniform": "uThickness",
    "default": 2.2,
    "min": 0.25,
    "max": 6,
    "step": 0.1
  },
  {
    "key": "spread",
    "uniform": "uSpread",
    "default": 1.65,
    "min": 0.3,
    "max": 2,
    "step": 0.05
  },
  {
    "key": "noiseScale",
    "uniform": "uNoiseScale",
    "default": 1,
    "min": 0.1,
    "max": 4,
    "step": 0.1
  },
  {
    "key": "glow",
    "uniform": "uGlow",
    "default": 1,
    "min": 0,
    "max": 3,
    "step": 0.1
  }
];

const shaderDefinition = {
  name: "shader-braided-lightning",
  blendMode: "normal",
  defaultConfig: { color: 0x4f80e3, alpha: 1, ...Object.fromEntries(PARAMETERS.map(p => [p.key, p.default])) },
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
uniform float uThickness;
uniform float uSpread;
uniform float uNoiseScale;
uniform float uGlow;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  return abs(0.5 - fract(p * p * 2.0)) * 2.0;
}
float noise11(float p) {
  float i = floor(p);
  float f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), f);
}
float hash12(vec2 p) {
  vec3 p3 = fract(p.xyx * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  return mix(
    mix(hash12(i), hash12(i + vec2(1, 0)), f.x),
    mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1)), f.x), f.y);
}
float fbm(vec2 p, int octaves) {
  float s = 0.0, m = 0.0, a = 1.0;
  for (int i = 0; i < octaves; i++) {
    s += a * noise(p);
    m += a;
    a *= 0.5;
    p *= mat2(1.6, 1.2, -1.2, 1.6);
  }
  return s / m;
}
float lightning(vec2 uv, float i, float pathX) {
  float n = fract(noise11(i * 3.0) * 3.0) * 2.0 - 1.0;
  // Defined equivalent of the source's reversed smoothstep, in path coordinates.
  float bend = n * 0.15 * (1.0 - smoothstep(-0.5, 1.0, abs(0.5 - pathX) * 1.6));
  float localX = pathX * 2.0 - 1.0;
  uv.y += (2.0 - localX * localX) * bend;
  uv.x -= uTime * uSpeed * 0.2;
  float d = fbm(uv * vec2(2.0 * uNoiseScale, 1.4) - vec2(0, i), 6);
  d = (d * 2.0 - 1.0) * 0.45;
  return max(abs(uv.y - d) / uThickness, 0.0001);
}
vec3 lightnings(vec2 uv, float pathX) {
  float t2 = uTime * uSpeed * 0.08;
  float d1 = lightning(uv, 21.17 + t2, pathX);
  float d2 = lightning(uv, 63.41 + t2, pathX);
  float d3 = lightning(uv, 77.69 + t2, pathX);
  float d4 = lightning(uv, 21.99 + t2, pathX);
  float dd = max(0.0, 1.0 - sqrt(d1 + d2 * d3 + d3 + d4 * d1) * 0.5);
  float d = 0.007 / sqrt(max(d1 * d2 * d3 * d4, 1e-8));
  vec3 col = uColor * sqrt(d);
  float md = 1.0 - dd;
  // Both contributions follow configured colors instead of fixed blue/pink RGB.
  col = col * 0.7 + 0.7 * uDetailColor * (4.0 * md * md + 3.5 * md) * md * d;
  col = mix(col, col * col, min(1.0, dd * dd * dd * dd));
  float closest = min(min(d1, d2), min(d3, d4));
  float core = 1.0 - smoothstep(0.0, 0.012, closest);
  return max(col * 0.6 * uGlow + uDetailColor * core, vec3(0.0));
}
void main(void) {
  float along = uSegmentStartDistance + vUv.x * uSegmentLength;
  float length = max(uTotalPathLength, 0.001);
  float pathX = clamp(along / length, 0.0, 1.0);
  // Continuous distance along all reflected/deflected legs, independent of screen rotation.
  vec2 uv = vec2((along - length * 0.5) * 2.0 / uBeamWidth, vUv.y * 2.0 - 1.0);
  uv.y /= uSpread;
  vec3 radiance = lightnings(uv, pathX);
  float energy = max(radiance.r, max(radiance.g, radiance.b));
  vec3 color = radiance / max(0.0001, energy);
  float cap = max(0.001, min(uBeamWidth * 0.15, length * 0.02));
  float ends = smoothstep(0.0, cap, along) * smoothstep(0.0, cap, length - along);
  float border = 1.0 - smoothstep(0.78, 1.0, abs(vUv.y * 2.0 - 1.0));
  float alpha = clamp(energy, 0.0, 1.0) * ends * border * uAlpha;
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
      uAlpha: clampNumber(config.alpha, 0, 1, this.defaultConfig.alpha),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1
    };
  }
};

export class BraidedLightningShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Braided Lightning Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.BraidedLightning.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.BraidedLightning.${p.key}`,
    hint: `foundry-beams.BraidedLightning.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
