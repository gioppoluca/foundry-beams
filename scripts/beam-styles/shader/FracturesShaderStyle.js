import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  { key: "cellSize", uniform: "uCellSize", default: 44, min: 12, max: 160, step: 1 },
  { key: "opening", uniform: "uOpening", default: 0.5, min: 0.05, max: 0.9, step: 0.05 },
  { key: "breakDuration", uniform: "uBreakDuration", default: 8, min: 0, max: 120, step: 0.5 },
  { key: "seed", uniform: "uSeed", default: 17, min: 0, max: 1000, step: 1 },
  { key: "debrisAmount", uniform: "uDebrisAmount", default: 0.65, min: 0, max: 1, step: 0.05 },
  { key: "debrisSpeed", uniform: "uDebrisSpeed", default: 1, min: 0.1, max: 3, step: 0.1 }
];

const shaderDefinition = {
  name: "shader-fractures",
  blendMode: "normal",
  defaultConfig: {
    color: 0x897766,
    alpha: 1,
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
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uCellSize;
uniform float uOpening;
uniform float uBreakDuration;
uniform float uSeed;
uniform float uDebrisAmount;
uniform float uDebrisSpeed;

vec2 hash2(vec2 p) {
  p += vec2(uSeed * 0.731, uSeed * 0.193);
  return fract(sin(vec2(dot(p, vec2(127.1,311.7)), dot(p, vec2(269.5,183.3)))) * 43758.5453);
}
float noise1(float x) {
  float i = floor(x), t = fract(x);
  t = t*t*(3.0-2.0*t);
  return mix(hash2(vec2(i, 71.0)).x, hash2(vec2(i+1.0, 71.0)).x, t);
}
// Fixed nearest/second-nearest sites form an irregular fracture network.
vec2 voronoi(vec2 p) {
  vec2 cell = floor(p), local = fract(p);
  float first = 10.0, second = 10.0;
  for (int y=-1; y<=1; y++) {
    for (int x=-1; x<=1; x++) {
      vec2 offset = vec2(float(x),float(y));
      vec2 delta = offset + 0.15 + 0.7*hash2(cell+offset) - local;
      float d = dot(delta,delta);
      if (d < first) { second = first; first = d; }
      else { second = min(second,d); }
    }
  }
  return vec2(sqrt(first), sqrt(second)-sqrt(first));
}
float rim(float x, float side, float progress) {
  float variation = noise1(x/uCellSize*1.7 + side*37.0);
  return uBeamWidth * (0.08 + 0.29*uOpening) * (0.7+0.5*variation) * progress;
}
void main() {
  // One opening per effect lifetime. Zero duration keeps the instant/static mode.
  float progress = uBreakDuration > 0.0 ? clamp(uTime/uBreakDuration,0.0,1.0) : 1.0;
  float openingProgress = smoothstep(0.15,1.0,progress);
  float reveal = smoothstep(0.0,0.08,progress);
  float along = uSegmentStartDistance + vUv.x*uSegmentLength;
  vec2 p = vec2(along,(vUv.y-0.5)*uBeamWidth);
  float side = p.y < 0.0 ? -1.0 : 1.0;
  float bank = abs(p.y)-rim(p.x,side,openingProgress);
  vec2 cells = voronoi(p/uCellSize);
  float edge = cells.y*uCellSize;
  float reach = 1.0-smoothstep(uBeamWidth*0.22,uBeamWidth*0.48,abs(p.y));
  float crackWidth = (0.6+uOpening*5.0)*reach*progress;
  float distanceToVoid = min(bank,edge-crackWidth);
  float aa = max(0.45,fwidth(distanceToVoid));
  float hole = 1.0-smoothstep(-aa,aa,distanceToVoid);
  float bevel = (1.0-smoothstep(0.0,3.5,distanceToVoid))*(1.0-hole);
  // The unbroken map is transparent; only void and narrow stone rims cover it.
  float coverage = hole+bevel;
  vec3 rgb = uColor * bevel * (0.38+0.30*cells.x);
  // Inner bank shading gives the otherwise black opening a little depth.
  float inner = smoothstep(-9.0,-1.0,bank)*(1.0-smoothstep(-1.0,0.0,bank));
  rgb += uColor*inner*0.12*hole;

  // Six local candidates per pixel; their anchors and phases are deterministic.
  // The Voronoi sites stay fixed; the opening grows once and then stops.
  float spacing = max(9.0,uCellSize*0.65);
  float bin = floor(p.x/spacing);
  for (int k=-1;k<=1;k++) {
    for (int s=0;s<2;s++) {
      float signSide = s==0 ? -1.0 : 1.0;
      vec2 id = vec2(bin+float(k),float(s)+201.0);
      vec2 random = hash2(id);
      if (random.x >= uDebrisAmount) continue;
      float anchorX = (bin+float(k)+0.2+0.6*random.y)*spacing;
      float phase = fract(uTime*uDebrisSpeed*(0.32+0.18*random.x)+random.y);
      float cycle = floor(uTime*uDebrisSpeed*(0.32+0.18*random.x)+random.y);
      vec2 variation = hash2(id+vec2(cycle*13.0,cycle*7.0));
      float bankY = rim(anchorX,signSide,openingProgress);
      vec2 center = vec2(anchorX+(variation.x-0.5)*spacing*0.35*phase,
                         signSide*bankY*(1.0-0.82*phase*phase));
      float size = min(uCellSize*0.14,uBeamWidth*0.09)*(0.55+0.6*variation.y)*(1.0-0.85*phase);
      float angle = variation.x*6.28318 + phase*(variation.y-0.5)*5.0;
      mat2 rotation = mat2(cos(angle),-sin(angle),sin(angle),cos(angle));
      vec2 q = rotation*(p-center);
      float shape = max(abs(q.x)*0.87+q.y*0.5,-q.y)-size*0.6;
      float chipAA = max(0.4,fwidth(shape));
      float chip = (1.0-smoothstep(-chipAA,chipAA,shape))
        *smoothstep(0.0,0.08,phase)*(1.0-smoothstep(0.7,1.0,phase))*smoothstep(0.15,0.35,progress);
      vec3 chipColor = uColor*(0.85-0.73*phase);
      rgb = mix(rgb,chipColor,chip);
      coverage = chip+coverage*(1.0-chip);
    }
  }
  float cap = min(8.0,uTotalPathLength*0.05);
  float ends = smoothstep(0.0,max(0.001,cap),along)
    *smoothstep(0.0,max(0.001,cap),uTotalPathLength-along);
  float border = 1.0-smoothstep(0.88,1.0,abs(vUv.y*2.0-1.0));
  float opacity = uAlpha*ends*border*reveal;
  fragmentColor = vec4(rgb*opacity,coverage*opacity);
}
`,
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

/** Fixed Voronoi sites, a timed floor opening and chips sinking into the void. */
export class FracturesShaderStyle extends ShaderBeamStyle {
  static id = "shader-fractures";
  static label = "Fractures Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static editorLabel = "foundry-beams.Fractures.Title";
  static editorNumbers = PARAMETERS.map(parameter => ({
    path: `shader.${parameter.key}`,
    label: `foundry-beams.Fractures.${parameter.key}`,
    hint: `foundry-beams.Fractures.${parameter.key}Hint`,
    min: parameter.min, max: parameter.max, step: parameter.step
  }));
}
