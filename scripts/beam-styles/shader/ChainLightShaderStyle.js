/**
 * Rotating chains with travelling surface illumination. The user's reference
 * https://www.shadertoy.com/view/3Xf3zN informed the rounded rectangular links
 * and alternating link planes. This material implements its own beam-local
 * geometry and surface compositing; no demo cameras or buffers. The demonic
 * variant adds paired conical spikes and transparent outlined link surfaces.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { ChainGlowBeamEffect } from "./ChainGlowBeamEffect.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

export const CHAIN_PARAMETERS = [
  { key: "linkLength", uniform: "uLinkLength", default: 1.1, min: 0.8, max: 2.4, step: 0.05 },
  { key: "wireThickness", uniform: "uWireThickness", default: 0.06, min: 0.035, max: 0.075, step: 0.005 },
  { key: "flowSpeed", uniform: "uFlowSpeed", default: 120, min: -400, max: 400, step: 5 },
  { key: "rotationSpeed", uniform: "uRotationSpeed", default: 0.6, min: -3, max: 3, step: 0.1 },
  { key: "pulseSpacing", uniform: "uPulseSpacing", default: 6, min: 2, max: 16, step: 0.5 },
  { key: "pulseWidth", uniform: "uPulseWidth", default: 1.4, min: 0.3, max: 4, step: 0.1 },
  { key: "pulseIntensity", uniform: "uPulseIntensity", default: 1, min: 0, max: 2, step: 0.1 },
  { key: "glowStrength", default: 1.5, min: 0, max: 4, step: 0.1 },
  { key: "glowRadius", default: 0.12, min: 0.02, max: 0.5, step: 0.01 }
];

export const chainShaderDefinition = {
  name: "shader-chain-light",
  blendMode: "normal",
  defaultMetalColor: 0xa6a8b0,
  defaultConfig: {
    color: 0xffbe55, alpha: 1,
    ...Object.fromEntries(CHAIN_PARAMETERS.map(p => [p.key, p.default]))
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
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uLinkLength;
uniform float uWireThickness;
uniform float uFlowSpeed;
uniform float uRotationSpeed;
uniform float uPulseSpacing;
uniform float uPulseWidth;
uniform float uPulseIntensity;
uniform float uDemonic;
uniform float uOutlineWidth;
mat2 chainRotation;

float boxDistance(vec2 p, vec2 halfSize) {
  vec2 q = abs(p)-halfSize;
  return length(max(q, 0.0))+min(max(q.x, q.y), 0.0);
}

// Finite cone with its point at the origin and base below it, as in the
// supplied shader's spike construction. The pair is mirrored across each link.
float coneDistance(vec3 p) {
  vec2 q = vec2(0.07, -0.20);
  vec2 w = vec2(length(p.xz), p.y);
  vec2 a = w-q*clamp(dot(w, q)/dot(q, q), 0.0, 1.0);
  vec2 b = w-q*vec2(clamp(w.x/q.x, 0.0, 1.0), 1.0);
  float d = min(dot(a, a), dot(b, b));
  float side = max(-(w.x*q.y-w.y*q.x), -(w.y-q.y));
  return sqrt(d)*sign(side);
}

float linkDistance(vec3 p, float index) {
  float pitch = uLinkLength-0.28;
  p.yz = chainRotation*p.yz;
  vec3 q = p-vec3((index+0.5)*pitch, 0.0, 0.0);
  float angle = 0.45+mod(index, 2.0)*1.57079632679;
  float c = cos(angle), s = sin(angle);
  q.yz = mat2(c, -s, s, c)*q.yz;
  float sideSize = uDemonic > 0.5 ? 0.13 : 0.18;
  float rounding = uDemonic > 0.5 ? 0.05 : 0.08;
  float ring = boxDistance(q.xy, vec2(uLinkLength*0.5-0.14, sideSize))-rounding;
  float body = length(vec2(ring, q.z))-uWireThickness;
  if (uDemonic < 0.5) return body;
  vec3 spike = vec3(q.x+0.08*sign(q.y), abs(q.y)-0.42, q.z);
  float spikes = coneDistance(spike)-0.008;
  float h = max(0.012-abs(body-spikes), 0.0)/0.012;
  return min(body, spikes)-h*h*0.003;
}

float surfaceDistance(vec3 p, float index) {
  if (uDemonic > 0.5) return linkDistance(p, index);
  float station = floor(p.x/(uLinkLength-0.28));
  float d = 1e5;
  for (int k=-1; k<=1; k++) d = min(d, linkDistance(p, station+float(k)));
  return d;
}

vec3 surfaceNormal(vec3 p, float index) {
  const float e = 0.0005;
  vec3 n = vec3(
    surfaceDistance(p+vec3(e, 0, 0), index)-surfaceDistance(p-vec3(e, 0, 0), index),
    surfaceDistance(p+vec3(0, e, 0), index)-surfaceDistance(p-vec3(0, e, 0), index),
    surfaceDistance(p+vec3(0, 0, e), index)-surfaceDistance(p-vec3(0, 0, e), index));
  return n/max(length(n), 0.00001);
}

float traceCoverage(vec3 origin, float index, float pixel, out vec3 surface) {
  float travel = 0.0, nearest = 1e5;
  surface = origin;
  for (int i=0; i<80; i++) {
    vec3 pos = origin-vec3(0.0, 0.0, travel);
    float d = surfaceDistance(pos, index);
    if (d < nearest) { nearest = d; surface = pos; }
    if (d < pixel*0.2) return 1.0;
    travel += max(d*0.85, pixel*0.1);
    if (travel > 1.0) break;
  }
  return 1.0-smoothstep(0.0, pixel, nearest);
}

void main(void) {
  float along = uSegmentStartDistance+vUv.x*uSegmentLength;
  float across = vUv.y-0.5;
  float pixel = max(fwidth(across), 0.0005);
  float angle = uTime*uRotationSpeed;
  chainRotation = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
  vec3 origin = vec3(along/uBeamWidth, across, 0.5);
  // A travelling band is evaluated on actual link surfaces, never on a
  // separate cylinder or screen-space stripe. Holes stay empty in both modes.
  float phase = along/uBeamWidth-uTime*uFlowSpeed/uBeamWidth;
  float distanceToPulse = abs(mod(phase+uPulseSpacing*0.5, uPulseSpacing)-uPulseSpacing*0.5);
  float halfWidth = min(uPulseWidth*0.5, uPulseSpacing*0.4);
  float pulse = (1.0-smoothstep(halfWidth*0.35, halfWidth, distanceToPulse))*uPulseIntensity;
  float fill = clamp(pulse, 0.0, 1.0);
  float alpha = 0.0;
  vec3 data = vec3(0.0);
  if (uDemonic > 0.5) {
    float station = floor(origin.x/(uLinkLength-0.28));
    float outline = 0.0, coverage = 0.0;
    // Trace neighbouring links independently so transparent front faces do
    // not hide the contours of the links behind them.
    for (int k=-1; k<=1; k++) {
      float index = station+float(k);
      vec3 surface;
      float linkCoverage = traceCoverage(origin, index, pixel, surface);
      if (linkCoverage <= 0.0) continue;
      vec3 n = surfaceNormal(surface, index);
      float edgeDistance = uWireThickness*(1.0-sqrt(max(0.0, 1.0-n.z*n.z)));
      float contour = 1.0-smoothstep(max(0.0, uOutlineWidth-pixel*0.5),
        uOutlineWidth+pixel*0.5, edgeDistance);
      outline = max(outline, contour*linkCoverage);
      coverage = max(coverage, linkCoverage);
    }
    float lightAlpha = coverage*fill;
    alpha = lightAlpha+outline*(1.0-lightAlpha);
    data = vec3(outline*(1.0-lightAlpha), 0.0, lightAlpha);
  } else {
    vec3 surface;
    alpha = traceCoverage(origin, 0.0, pixel, surface);
    if (alpha > 0.0) {
      vec3 n = surfaceNormal(surface, 0.0);
      vec3 light = normalize(vec3(-0.4, 0.7, 1.0));
      vec3 halfway = normalize(light+vec3(0.0, 0.0, 1.0));
      float diffuse = max(dot(n, light), 0.0);
      float specular = pow(max(dot(n, halfway), 0.0), 48.0);
      float rim = pow(1.0-max(n.z, 0.0), 3.0);
      data = vec3((0.16+0.65*diffuse+0.2*rim)*(1.0-fill),
        specular*mix(0.75, 0.25, fill), (0.6+0.4*diffuse)*fill)*alpha;
    }
  }
  float cap = max(0.001, min(uBeamWidth*0.08, uTotalPathLength*0.02));
  float ends = smoothstep(0.0, cap, along)*smoothstep(0.0, cap, uTotalPathLength-along);
  float edge = 1.0-smoothstep(0.47, 0.5, abs(across));
  // Tonal data for the bloom filter: material/outline, specular, lit surface,
  // coverage. Only emissive channels contribute to the surrounding halo.
  fragmentColor = vec4(data, alpha)*ends*edge*uAlpha;
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    return {
      uTime: 0,
      uDemonic: this.demonic ? 1 : 0,
      uOutlineWidth: clampNumber(config.outlineWidth, 0.002, 0.025, 0.008),
      uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uMetalColor: new Float32Array(colorToVec3(config.detailColorHex ?? this.defaultMetalColor)),
      uAlpha: clampNumber(config.alpha, 0, 1, 1),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      ...Object.fromEntries(CHAIN_PARAMETERS.filter(p => p.uniform).map(p => [p.uniform, clampNumber(config[p.key], p.min, p.max, p.default)]))
    };
  }
};

export class ChainLightShaderStyle extends ShaderBeamStyle {
  static id = chainShaderDefinition.name;
  static label = "Solid Chain Shader";
  static shaderDefinition = chainShaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;
  static editorLabel = "foundry-beams.ChainLight.Title";
  static editorNumbers = CHAIN_PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.ChainLight.${p.key}`,
    hint: `foundry-beams.ChainLight.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));

  static createEffect(context) {
    return new ChainGlowBeamEffect({ ...context, styleClass: this });
  }

  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }
}
