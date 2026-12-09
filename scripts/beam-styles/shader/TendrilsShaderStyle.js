/** A moving mucous cord with independently growing, tapering lashes on both flanks. */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { buildSegmentRectangle } from "../../geometry/BeamPathCalculator.js";
import { segmentPlanes, dotDifference } from "../../geometry/BeamContactGeometry.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

// One table supplies defaults, editor constraints and GPU limits. Reach and
// spacing are Scene pixels; tissue thickness is a percentage of beam width.
const PARAMETERS = [
  { key: "reach", uniform: "uReach", default: 44, min: 8, max: 160, step: 2, label: "Reach", hint: "ReachHint" },
  { key: "spacing", uniform: "uSpacing", default: 76, min: 36, max: 220, step: 4, label: "Spacing", hint: "SpacingHint" },
  { key: "flowSpeed", uniform: "uFlowSpeed", default: 40, min: -220, max: 220, step: 5, label: "FlowSpeed", hint: "FlowSpeedHint" },
  { key: "lashRate", uniform: "uLashRate", default: 0.65, min: 0, max: 2.5, step: 0.05, label: "LashRate", hint: "LashRateHint" },
  { key: "thickness", uniform: "uThickness", default: 100, min: 35, max: 140, step: 5, label: "Thickness", hint: "ThicknessHint" },
  { key: "contortion", uniform: "uContortion", default: 1, min: 0, max: 1.5, step: 0.05, label: "Contortion", hint: "ContortionHint" },
  { key: "variation", uniform: "uVariation", default: 1, min: 0, max: 1, step: 0.05, label: "Variation", hint: "VariationHint" },
  { key: "wetness", uniform: "uWetness", default: 0.8, min: 0, max: 1, step: 0.05, label: "Wetness", hint: "WetnessHint" }
];

const shaderDefinition = {
  name: "shader-tendrils",
  blendMode: "normal",
  defaultConfig: {
    color: 0x829c59, alpha: 0.98, lashes: { enabled: true },
    ...Object.fromEntries(PARAMETERS.map(parameter => [parameter.key, parameter.default]))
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
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uDrawWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform vec3 uStartPlane;
uniform vec3 uEndPlane;
uniform vec2 uRootInterval;
uniform float uReach;
uniform float uSpacing;
uniform float uFlowSpeed;
uniform float uLashRate;
uniform float uThickness;
uniform float uContortion;
uniform float uVariation;
uniform float uWetness;
uniform float uLashes;
uniform float uSeed;

const float TAU = 6.28318530718;

// Stations keep one identity as they travel. A new lash cycle changes its
// reach and curl only while the previous tip is fully inside the central cord.
float anatomyHash(float key) {
  return fract(sin(key * 127.1 + uSeed * 311.7) * 43758.5453);
}

// Three overlapping strands move along one cumulative path coordinate. The
// same function also supplies each side lash's exact attachment point.
float carrier(float distanceAlongPath, float index) {
  float flow = distanceAlongPath - uTime * uFlowSpeed;
  return uBeamWidth * ((index - 1.0) * 0.19
    + 0.085 * sin(flow * 0.045 + index * 2.2 + uSeed * TAU)
    + 0.045 * sin(flow * 0.119 + index * 3.7 + uTime * uLashRate * 0.8));
}

// Return coverage and premultiplied scalar light. Rounded cross-sections,
// a narrow damp ridge and travelling striations give tissue rather than glow.
vec2 tissue(float signedDistance, float radius, float along, float pixel, float weight) {
  float edge = abs(signedDistance) - radius;
  float coverage = clamp(0.5 - edge / pixel, 0.0, 1.0) * weight;
  float radial = clamp(signedDistance / max(radius, pixel * 0.35), -1.0, 1.0);
  float roundness = sqrt(max(0.0, 1.0 - radial * radial));
  float diffuse = 0.24 + 0.62 * roundness - 0.10 * radial;
  float ridge = pow(max(0.0, 1.0 - abs(radial + 0.36)), 12.0);
  float film = 0.82 + 0.18 * sin(along * 0.16 + uSeed * TAU);
  float light = diffuse + uWetness * (0.68 * ridge * film + 0.08 * roundness);
  return vec2(coverage, coverage * light);
}

// Interpolate five anatomical knots as four Catmull-Rom spans. The neighbouring
// knots provide matching tangents at every join, allowing several bends in one
// connected lash. Endpoint extrapolation keeps the root and tip exact.
vec2 lashPoint(float t, vec2 a, vec2 b, vec2 c, vec2 d, vec2 e) {
  float span = min(floor(t * 4.0), 3.0);
  float h = t * 4.0 - span;
  vec2 p0; vec2 p1; vec2 p2; vec2 p3;
  if (span < 1.0) { p0 = 2.0*a-b; p1 = a; p2 = b; p3 = c; }
  else if (span < 2.0) { p0 = a; p1 = b; p2 = c; p3 = d; }
  else if (span < 3.0) { p0 = b; p1 = c; p2 = d; p3 = e; }
  else { p0 = c; p1 = d; p2 = e; p3 = 2.0*e-d; }
  return 0.5 * (2.0*p1 + (-p0+p2)*h
    + (2.0*p0-5.0*p1+4.0*p2-p3)*h*h
    + (-p0+3.0*p1-3.0*p2+p3)*h*h*h);
}

// Sixteen connected pieces sample the complete multi-bend lash. The nearest
// piece supplies its tapered cross-section; segment joins have no alpha seams.
// Knot positions are computed once per candidate, with no random lookup or
// trigonometry inside this fixed-size distance loop.
vec2 lash(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d, vec2 e, float radius, float pixel, float weight) {
  float closest = 1e8;
  float signedDistance = 0.0;
  float selectedRadius = radius;
  float selectedAlong = 0.0;
  vec2 previous = a;
  for (int stepIndex = 1; stepIndex <= 16; stepIndex++) {
    float t = float(stepIndex) / 16.0;
    vec2 next = lashPoint(t, a, b, c, d, e);
    vec2 direction = next - previous;
    float squareLength = max(dot(direction, direction), 0.00001);
    float h = clamp(dot(p - previous, direction) / squareLength, 0.0, 1.0);
    float along = (float(stepIndex - 1) + h) / 16.0;
    float tubeRadius = radius * (0.03 + 0.97 * pow(1.0 - along, 0.72));
    vec2 difference = p - previous - direction * h;
    float distanceToCurve = length(difference);
    float edge = distanceToCurve - tubeRadius;
    if (edge < closest) {
      closest = edge;
      float side = dot(difference, vec2(-direction.y, direction.x));
      signedDistance = distanceToCurve * (side < 0.0 ? -1.0 : 1.0);
      selectedRadius = tubeRadius;
      selectedAlong = along;
    }
    previous = next;
  }
  return tissue(signedDistance, selectedRadius, selectedAlong * uSpacing, pixel, weight);
}

void main(void) {
  float localDistance = vUv.x * uSegmentLength;
  float s = uSegmentStartDistance + localDistance;
  // The canonical quad starts on +normal at UV.y=0, so this sign also keeps
  // local wall-plane uniforms in the same basis as the world rectangle.
  float y = (0.5 - vUv.y) * uDrawWidth;
  float flow = s - uTime * uFlowSpeed;
  // Derivatives are evaluated before any non-uniform branch control flow.
  float pixel = max(0.12, max(fwidth(s), fwidth(y)));
  vec2 network = vec2(0.0);

  for (int index = 0; index < 3; index++) {
    float key = float(index);
    float center = carrier(s, key);
    float slope = (carrier(s + 0.5, key) - carrier(s - 0.5, key));
    float distanceToCord = (y - center) / sqrt(1.0 + slope * slope);
    float radius = uBeamWidth * 0.17 * uThickness
      * (0.90 + 0.10 * sin(flow * 0.071 + key * 2.7));
    network = max(network, tissue(distanceToCord, radius, flow + key * 8.0, pixel, 1.0));
  }

  float cell = floor(flow / uSpacing);
  if (uLashes > 0.5) for (int neighbour = -1; neighbour <= 1; neighbour++) {
    float station = cell + float(neighbour);
    for (int sideIndex = 0; sideIndex < 2; sideIndex++) {
      float flank = sideIndex == 0 ? -1.0 : 1.0;
      float key = station * 13.0 + float(sideIndex) * 41.0;
      // Separate station bands prevent deliberate opposed pairs. Individual
      // gaps vary, and the whole root sequence travels instead of being tiled
      // into a sprite layout fixed to a particular segment length.
      float rootFraction = sideIndex == 0 ? 0.10 + 0.27 * anatomyHash(key + 1.0)
        : 0.59 + 0.29 * anatomyHash(key + 1.0);
      float root = (station + rootFraction) * uSpacing + uTime * uFlowSpeed;
      float rootFade = smoothstep(0.0, 8.0, root - uRootInterval.x)
        * smoothstep(0.0, 8.0, uRootInterval.y - root);
      // Each root keeps its own clock multiplier. This avoids all lashes
      // repeating after one global period without changing time mid-cycle.
      float rate = mix(1.0, 0.67 + 0.76 * anatomyHash(key + 3.0), uVariation);
      float age = uTime * uLashRate * rate + anatomyHash(key + 2.0);
      float phase = fract(age);
      float cycle = floor(age);
      float anatomy = key + cycle * 71.0;
      // Independent channels prevent a long lash from always being the same
      // thick, slow shape. New anatomy becomes visible only after a rest gap.
      float lengthChoice = anatomyHash(anatomy + 10.0);
      float thicknessChoice = anatomyHash(anatomy + 11.0);
      float curl = anatomyHash(anatomy + 12.0) * 2.0 - 1.0;
      float extensionEnd = mix(0.25, 0.17 + 0.19 * anatomyHash(anatomy + 13.0), uVariation);
      float retractStart = mix(0.48, 0.40 + 0.26 * anatomyHash(anatomy + 14.0), uVariation);
      float growth = smoothstep(0.035, extensionEnd, phase) * (1.0 - smoothstep(retractStart, 0.94, phase));
      float reachFactor = mix(0.78, 0.18 + 0.82 * pow(lengthChoice, 0.72), uVariation);
      float extension = uReach * reachFactor * growth;
      float swing = sin(phase * TAU + anatomyHash(key + 6.0) * TAU);
      float skew = uSpacing * mix(0.24, 0.12 + 0.24 * anatomyHash(anatomy + 15.0), uVariation) * swing;
      float attachment = carrier(root, float(sideIndex * 2));
      float radius = min(max(uBeamWidth * 0.48, 3.8) * uThickness * mix(0.95, 0.60 + 0.65 * thicknessChoice, uVariation), uSpacing * 0.18)
        * sqrt(growth) / (1.0 + 0.15 * growth);
      // At rest there is no visible free tip to jump when cycle parameters
      // change. The carrier remains present underneath every attachment.
      if (growth > 0.001 && rootFade > 0.0 && abs(s - root) < uSpacing * 0.80 + radius) {
        vec2 a = vec2(root, attachment);
        float handedness = curl < 0.0 ? -1.0 : 1.0;
        // Bound the longitudinal folds by spacing, even at maximum reach.
        // All spans stay inside the existing three-station search window.
        float bend = min(extension * 0.40, uSpacing * 0.18) * uContortion * handedness;
        float writhe = sin(phase * TAU + anatomyHash(anatomy + 16.0) * TAU);
        float bendA = mix(0.80, 0.45 + 0.55 * anatomyHash(anatomy + 17.0), uVariation) * (0.86 + 0.14 * writhe);
        float bendB = mix(0.85, 0.15 + 0.90 * anatomyHash(anatomy + 18.0), uVariation) * (0.86 - 0.14 * writhe);
        float bendC = mix(0.75, -0.20 + 1.20 * anatomyHash(anatomy + 19.0), uVariation);
        // Uneven knot heights and occasional softened/reversed folds avoid
        // stamping the same accordion shape at a different overall scale.
        float kneeA = mix(0.24, 0.14 + 0.20 * anatomyHash(anatomy + 23.0), uVariation);
        float kneeB = mix(0.50, 0.37 + 0.22 * anatomyHash(anatomy + 24.0), uVariation);
        float kneeC = mix(0.83, 0.68 + 0.22 * anatomyHash(anatomy + 20.0), uVariation);
        float tipReach = mix(0.85, 0.65 + 0.29 * anatomyHash(anatomy + 22.0), uVariation);
        float tipTurn = mix(0.55, -0.25 + 1.15 * anatomyHash(anatomy + 21.0), uVariation);
        vec2 b = a + vec2(skew * 0.20 + bend * bendA, flank * extension * kneeA);
        vec2 c = a + vec2(skew * 0.45 - bend * bendB, flank * extension * kneeB);
        vec2 d = a + vec2(skew * 0.65 + bend * bendC, flank * extension * kneeC);
        vec2 e = a + vec2(skew * 0.45 - bend * tipTurn, flank * extension * tipReach);
        network = max(network, lash(vec2(s, y), a, b, c, d, e, radius, pixel, rootFade));
      }
    }
  }

  // Widening the drawing quad never grants permission to cross a known wall.
  // These local-coordinate planes are the shared incident-side path planes.
  vec3 position = vec3(localDistance, y, 1.0);
  float wallDistance = min(dot(uStartPlane, position), dot(uEndPlane, position));
  float walls = clamp(0.5 + wallDistance / pixel, 0.0, 1.0);
  float ends = smoothstep(0.0, 5.0, s) * smoothstep(0.0, 5.0, uTotalPathLength - s);
  network *= uAlpha * walls * ends;
  // NORMAL compositing receives premultiplied tissue. Highlights follow the
  // beam tint; they do not add a separate luminous white core or emitter.
  vec3 color = min(uColor * (network.y / max(network.x, 0.00001)), vec3(1.0));
  fragmentColor = vec4(color * network.x, network.x);
}
`,

  /** Resolve bounded material values once per refresh; the effect supplies path metrics and time. */
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const uniforms = {
      uTime: 0, uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uAlpha: clampNumber(config.alpha, 0, 1, this.defaultConfig.alpha),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      uStartPlane: new Float32Array([1, 0, 0]), uEndPlane: new Float32Array([-1, 0, 1]),
      uRootInterval: new Float32Array([0, 1]),
      uLashes: config.lashes?.enabled === false ? 0 : 1, uSeed: seedFromId(config.id ?? this.name)
    };
    for (const parameter of PARAMETERS) uniforms[parameter.uniform] = clampNumber(config[parameter.key], parameter.min, parameter.max, parameter.default);
    uniforms.uThickness *= 0.01;
    // Leave room for root curvature, the largest tube and antialias coverage.
    // Reach stays in Scene pixels rather than ballooning with a wider core.
    uniforms.uDrawWidth = 2 * ((uniforms.uLashes ? uniforms.uReach : 0) + uniforms.uBeamWidth * 0.80 + 2);
    return uniforms;
  }
};

/** Derive independent stations from the stable beam identity, not a per-frame random seed. */
function seedFromId(value) {
  let hash = 2166136261;
  for (const character of String(value)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

export class TendrilsShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Tendrils Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static editorLabel = "foundry-beams.Tendrils.Title";
  static editorToggles = [{ path: "shader.lashes.enabled", label: "foundry-beams.Tendrils.Lashes" }];
  static editorNumbers = PARAMETERS.map(parameter => ({ path: `shader.${parameter.key}`,
    label: `foundry-beams.Tendrils.${parameter.label}`, hint: `foundry-beams.Tendrils.${parameter.hint}`,
    min: parameter.min, max: parameter.max, step: parameter.step }));

  /** Supply cosmetic width and local wall planes without changing the canonical path or gameplay geometry. */
  static getSegmentDrawing({ path, segment, uniforms }) {
    const tangent = { x: segment.dx / segment.length, y: segment.dy / segment.length };
    const [start, end] = segmentPlanes(path, segment);
    const previous = path.segments[segment.index - 1];
    // Convert world normals to the quad's longitudinal/lateral coordinate basis.
    const plane = value => new Float32Array([
      value.normal.x * tangent.x + value.normal.y * tangent.y,
      value.normal.x * segment.normal.x + value.normal.y * segment.normal.y,
      dotDifference(segment.start, value.point, value.normal)
    ]);
    // A lash belongs to its actual reflected leg. Fading its root at real
    // contacts prevents a neighbouring leg's extrapolated curve appearing as
    // a detached tip. Artificial straight splits retain the full interval.
    const rootStart = previous?.collision?.reflected ? uniforms.uSegmentStartDistance : 0;
    const rootEnd = segment.collision ? uniforms.uSegmentStartDistance + uniforms.uSegmentLength : uniforms.uTotalPathLength;
    return { rectangle: buildSegmentRectangle(segment.start, segment.end, segment.normal, uniforms.uDrawWidth),
      uniforms: { uStartPlane: plane(start), uEndPlane: plane(end), uRootInterval: new Float32Array([rootStart, rootEnd]) } };
  }
}
