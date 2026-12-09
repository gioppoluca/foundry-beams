import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

// Defaults, editor attributes and GPU limits share one parameter table.
// Longitudinal distances are canvas pixels; thickness and spread are percentages.
const PARAMETERS = [
  { key: "waveLength", uniform: "uWaveLength", default: 180, min: 40, max: 600, step: 5,
    label: "WaveLength", hint: "WaveLengthHint" },
  { key: "speed", uniform: "uSpeed", default: 90, min: -400, max: 400, step: 5,
    label: "Speed", hint: "SpeedHint" },
  { key: "pulseStrength", uniform: "uPulseStrength", default: 0.8, min: 0, max: 1, step: 0.05,
    label: "PulseStrength", hint: "PulseStrengthHint" },
  { key: "veinWidth", uniform: "uVeinWidth", default: 8, min: 2, max: 14, step: 0.5,
    label: "VeinWidth", hint: "VeinWidthHint" },
  { key: "branchSpacing", uniform: "uBranchSpacing", default: 120, min: 60, max: 300, step: 5,
    label: "BranchSpacing", hint: "BranchSpacingHint" },
  { key: "spread", uniform: "uSpread", default: 80, min: 30, max: 95, step: 5,
    label: "Spread", hint: "SpreadHint" }
];

/** A persistent vascular network carrying a travelling pulse and optional growing side branches. */
const shaderDefinition = {
  name: "shader-veins",
  blendMode: "normal",
  defaultConfig: {
    color: 0xc83250,
    alpha: 0.98,
    branches: { enabled: true },
    growth: { enabled: true },
    ...Object.fromEntries(PARAMETERS.map(parameter => [parameter.key, parameter.default]))
  },
  defaultBaseLine: { enabled: false },

  // An explicit WebGL 2 program keeps derivative-based line coverage available
  // without extension directives or changes to the shared program factory.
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
uniform float uPulseStrength;
uniform float uVeinWidth;
uniform float uBranchSpacing;
uniform float uSpread;
uniform float uFineBranches;
uniform float uBranchGrowth;
uniform float uSeed;

const float TAU = 6.28318530718;

// Only position and beam identity affect anatomy. Time never enters this hash.
float branchHash(float value) {
  return fract(sin(value * 127.1 + uSeed * 311.7) * 43758.5453);
}

// One pulse field drives lumen brightness, vessel dilation and branch growth.
// Accumulated path distance carries it through every reflected segment.
float pulseAt(float distanceAlongPath) {
  float phase = TAU * (distanceAlongPath - uTime * uSpeed) / uWaveLength;
  return pow(0.5 + 0.5 * cos(phase), 4.0);
}

// Three smooth, unequal centerlines form the permanent vascular bundle.
// Their curvature and the small diameter variations stay fixed during a pulse.
float trunkCenter(float distanceAlongPath, float index) {
  float along = distanceAlongPath / uBranchSpacing;
  float seed = uSeed * TAU;
  float curve = (index - 1.0) * 0.44
    + 0.20 * sin(along * 2.2 + seed + index * 1.9)
    + 0.10 * sin(along * 5.7 + index * 3.1 - seed * 0.7)
    + 0.055 * sin(along * 10.1 + index * 2.7 + seed);
  float opening = mix(0.15, 1.0, smoothstep(0.0, uBranchSpacing * 0.4, distanceAlongPath));
  return curve * uBeamWidth * 0.5 * uSpread * 0.01 * opening;
}

// Return (alpha, premultiplied scalar light). Box-filtered strip coverage
// preserves thin vessels at reduced zoom without adding a geometric baseline.
vec2 vessel(float signedDistance, float radius, float pulse, float weight) {
  float footprint = max(fwidth(signedDistance), 0.0001);
  float coverage = clamp((radius - signedDistance) / footprint + 0.5, 0.0, 1.0)
    - clamp((-radius - signedDistance) / footprint + 0.5, 0.0, 1.0);
  float radial = clamp(abs(signedDistance) / max(radius, footprint * 0.5), 0.0, 1.0);
  float section = 0.62 + 0.38 * sqrt(max(0.0, 1.0 - radial * radial));
  float light = (0.52 + 0.48 * uPulseStrength * pulse) * section;
  float alpha = coverage * weight * (0.80 + 0.18 * uPulseStrength * pulse);
  return vec2(alpha, alpha * light);
}

void main(void) {
  float distanceAlongPath = uSegmentStartDistance + vUv.x * uSegmentLength;
  float acrossPath = (vUv.y - 0.5) * uBeamWidth;
  float pulse = pulseAt(distanceAlongPath);
  float diameter = uBeamWidth * uVeinWidth * 0.01;
  float radius = diameter * 0.5 * (1.0 + 0.35 * uPulseStrength * pulse);
  float centers[3];
  vec2 network = vec2(0.0);

  // The permanent carriers remain visible even between pulses. A union keeps
  // intersections from adding brightness or whitening the selected color.
  for (int index = 0; index < 3; index++) {
    float key = float(index);
    centers[index] = trunkCenter(distanceAlongPath, key);
    float diameterVariation = 0.86 + 0.14 * sin(distanceAlongPath * 0.037 + key * 2.3 + uSeed * TAU);
    network = max(network, vessel(acrossPath - centers[index], radius * diameterVariation, pulse, 1.0));
  }

  float cell = floor(distanceAlongPath / uBranchSpacing);
  float withinCell = fract(distanceAlongPath / uBranchSpacing);

  // Permanent anastomoses fork from one carrier and rejoin its neighbour.
  // At both endpoints the connector uses exactly that carrier's centerline.
  for (int index = 0; index < 2; index++) {
    float key = cell * 7.0 + float(index) * 13.0;
    float begin = 0.10 + 0.16 * branchHash(key + 1.0);
    float end = 0.75 + 0.15 * branchHash(key + 2.0);
    float local = (withinCell - begin) / (end - begin);
    float center = mix(centers[index], centers[index + 1], smoothstep(0.0, 1.0, local));
    float window = step(0.0, local) * (1.0 - step(1.0, local));
    network = max(network, vessel(acrossPath - center, radius * 0.58, pulse, window * 0.90));
  }

  // Only the fine twigs retract. Their visible interval always begins at the
  // parent node; the moving tip follows a fixed curve rather than redrawing it.
  for (int sideIndex = 0; sideIndex < 2; sideIndex++) {
    float side = sideIndex == 0 ? -1.0 : 1.0;
    int parent = sideIndex == 0 ? 0 : 2;
    float key = cell * 11.0 + float(sideIndex) * 19.0;
    float begin = 0.18 + 0.18 * branchHash(key + 4.0);
    float extent = 0.34 + 0.18 * branchHash(key + 5.0);
    float local = (withinCell - begin) / extent;
    float curve = smoothstep(0.0, 1.0, local);
    float reach = (0.19 + 0.07 * branchHash(key + 6.0)) * uBeamWidth * 0.5 * uSpread * 0.01;
    float center = centers[parent] + side * reach * curve;
    float rootDistance = (cell + begin) * uBranchSpacing;
    float rootPulse = smoothstep(0.05, 0.65, pulseAt(rootDistance));
    float growth = mix(1.0, rootPulse, uPulseStrength * uBranchGrowth);
    float tipSoftness = max(0.02, fwidth(local));
    float window = step(0.0, local) * smoothstep(0.0, tipSoftness, growth - local) * uFineBranches;
    float taper = mix(0.52, 0.16, clamp(local, 0.0, 1.0));
    network = max(network, vessel(acrossPath - center, radius * taper, pulse, window * 0.85));

    // A smaller fork can appear only after its parent twig reaches this node.
    // Sharing its growth window keeps the child attached during retraction.
    float fork = smoothstep(0.42, 0.92, local);
    float forkCenter = center - side * reach * 0.50 * fork;
    float forkWindow = window * step(0.42, local);
    float forkRadius = radius * mix(0.25, 0.10, fork);
    network = max(network, vessel(acrossPath - forkCenter, forkRadius, pulse, forkWindow * 0.80));
  }

  float edgeSoftness = min(0.25, fwidth(vUv.y));
  float edge = 1.0 - smoothstep(0.84, 1.0 + edgeSoftness, abs(vUv.y * 2.0 - 1.0));
  float capLength = max(0.001, min(6.0, uTotalPathLength * 0.05));
  float ends = smoothstep(0.0, capLength, distanceAlongPath)
    * smoothstep(0.0, capLength, uTotalPathLength - distanceAlongPath);
  network *= uAlpha * edge * ends;

  // NORMAL compositing receives premultiplied output. The gaps between veins
  // stay transparent; all visible tissue uses the same base color vector.
  fragmentColor = vec4(uColor * network.y, network.x);
}
`,

  /** Bound material choices, derive a stable anatomy seed and leave path metrics to the renderer. */
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const uniforms = {
      uTime: 0,
      uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uAlpha: clampNumber(config.alpha, 0, 1, this.defaultConfig.alpha),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      uFineBranches: config.branches?.enabled === false ? 0 : 1,
      uBranchGrowth: config.growth?.enabled === false ? 0 : 1,
      uSeed: seedFromId(config.id ?? this.name)
    };
    for (const parameter of PARAMETERS) {
      uniforms[parameter.uniform] = clampNumber(config[parameter.key], parameter.min, parameter.max, parameter.default);
    }
    return uniforms;
  }
};

/** Derive a reproducible anatomy seed from the stable beam identity. */
function seedFromId(value) {
  let hash = 2166136261;
  for (const character of String(value)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

/** Material definition only; the existing shader effect owns geometry, time and native canvas attachment. */
export class VeinsShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Veins Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static editorLabel = "foundry-beams.Veins.Title";
  static editorToggles = [
    { path: "shader.branches.enabled", label: "foundry-beams.Veins.Branches" },
    { path: "shader.growth.enabled", label: "foundry-beams.Veins.Growth" }
  ];
  static editorNumbers = PARAMETERS.map(parameter => ({
    path: `shader.${parameter.key}`, label: `foundry-beams.Veins.${parameter.label}`,
    hint: `foundry-beams.Veins.${parameter.hint}`, min: parameter.min, max: parameter.max, step: parameter.step
  }));
}
