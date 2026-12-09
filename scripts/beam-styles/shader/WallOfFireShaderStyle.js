import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  { key: "speed", uniform: "uSpeed", default: 1, min: 0, max: 4, step: 0.1 },
  { key: "flameScale", uniform: "uFlameScale", default: 32, min: 8, max: 160, step: 1 },
  { key: "intensity", uniform: "uIntensity", default: 1.1, min: 0.3, max: 2, step: 0.1 },
  { key: "embers", uniform: "uEmbers", default: 0.65, min: 0, max: 1, step: 0.05 },
  { key: "seed", uniform: "uSeed", default: 23, min: 0, max: 1000, step: 1 }
];

const shaderDefinition = {
  name: "shader-wall-of-fire",
  blendMode: "normal",
  defaultConfig: {
    color: 0xffa02b, alpha: 1,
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
uniform float uFlameScale;
uniform float uIntensity;
uniform float uEmbers;
uniform float uSeed;

float hash(vec2 p) {
  return fract(sin(dot(p+uSeed,vec2(127.1,311.7)))*43758.5453);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p) {
  float value=0.0, weight=0.57;
  for(int i=0;i<4;i++) {
    value+=weight*noise(p);
    p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(13.7,9.2);
    weight*=0.48;
  }
  return value;
}
void main() {
  float along=uSegmentStartDistance+vUv.x*uSegmentLength;
  float across=(vUv.y-0.5)*uBeamWidth;
  float t=uTime*uSpeed;
  // World-sized cells keep the fire equally detailed on short and long paths.
  vec2 p=vec2(along,across)/uFlameScale;
  vec2 warp=vec2(noise(p*0.73+vec2(t*0.28,-t*0.43)),
                 noise(p*0.81+vec2(-t*0.32,t*0.39)))-0.5;
  // Independent motion on both axes depicts boiling fire seen from above,
  // rather than a vertical curtain or a stream travelling down the beam.
  float fire=fbm(p+warp*1.8+vec2(t*0.15,-t*0.29));
  float detail=noise(p*3.1+warp+vec2(-t*0.6,t*0.7));
  float radius=abs(vUv.y*2.0-1.0);
  float ridge=0.55+0.28*noise(vec2(along/uFlameScale*1.4,t*0.7))
                   +0.15*noise(vec2(along/uFlameScale*2.3,-t*0.55+sign(across)*17.0));
  float body=1.0-smoothstep(ridge-0.25,ridge+0.12,radius);
  float tongues=smoothstep(0.40,0.72,fire+0.18*detail)
                *(1.0-smoothstep(0.4,0.98,radius));
  float heat=clamp((fire*0.9+detail*0.18+(1.0-radius)*0.35)*uIntensity,0.0,1.0);
  // Temperature varies brightness; hue comes entirely from the configured colors.
  vec3 cool=uColor*0.35;
  vec3 rgb=mix(cool,uColor,smoothstep(0.18,0.60,heat));
  rgb=mix(rgb,uDetailColor,smoothstep(0.60,0.97,heat));
  float coverage=max(body*(0.50+0.45*fire),tongues*0.85);
  float glow=(1.0-smoothstep(0.35,1.0,radius))*0.16;
  rgb=mix(uColor*0.6,rgb,coverage/max(0.001,coverage+glow));
  coverage=min(1.0,coverage+glow);

  // Flecks spread across the wall footprint; there is no screen-up direction.
  float spacing=max(8.0,uFlameScale*0.6);
  float bin=floor(along/spacing);
  for(int k=-1;k<=1;k++) {
    float id=bin+float(k);
    float random=hash(vec2(id,77));
    float phase=fract(t*(0.38+random*0.35)+random);
    float side=hash(vec2(id,91))<0.5?-1.0:1.0;
    vec2 center=vec2((id+0.5)*spacing+sin(phase*5.0+id)*spacing*0.14,
                    side*uBeamWidth*(0.09+0.35*phase));
    vec2 q=vec2(along,across)-center;
    float size=max(0.6,min(2.2,uBeamWidth*0.025))*(1.0-phase*0.7);
    float aa=max(0.3,fwidth(length(q)));
    float spark=(1.0-smoothstep(size-aa,size+aa,length(q)))
      *smoothstep(0.0,0.12,phase)*(1.0-smoothstep(0.55,1.0,phase))*uEmbers;
    rgb=mix(rgb,uDetailColor,spark);
    coverage=spark+coverage*(1.0-spark);
  }
  float cap=max(0.001,min(uBeamWidth*0.22,uTotalPathLength*0.08));
  float ends=smoothstep(0.0,cap,along)*smoothstep(0.0,cap,uTotalPathLength-along);
  float border=1.0-smoothstep(0.93,1.0,radius);
  float alpha=clamp(coverage*ends*border*uAlpha,0.0,1.0);
  fragmentColor=vec4(rgb*alpha,alpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width = Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const uniforms = {
      uTime: 0,
      uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uDetailColor: new Float32Array(colorToVec3(config.detailColorHex ?? config.color ?? this.defaultConfig.color)),
      uAlpha: clampNumber(config.alpha, 0, 1, 1),
      uBeamWidth: Number.isFinite(width) && width > 0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1
    };
    for (const p of PARAMETERS) uniforms[p.uniform] = clampNumber(config[p.key], p.min, p.max, p.default);
    return uniforms;
  }
};

/** A continuous fire front seen from overhead, with turbulent cells and drifting embers. */
export class WallOfFireShaderStyle extends ShaderBeamStyle {
  static id = "shader-wall-of-fire";
  static label = "Wall of Fire Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static supportsDetailColor = true;

  /** Carry the shared optional secondary color into this shader's flat uniforms. */
  static resolveConfig(context) {
    return {
      ...super.resolveConfig(context),
      detailColorHex: context.beam.style?.config?.detailColorHex ?? null
    };
  }

  static editorLabel = "foundry-beams.WallOfFire.Title";
  static editorNumbers = PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.WallOfFire.${p.key}`,
    hint: `foundry-beams.WallOfFire.${p.key}Hint`, min: p.min, max: p.max, step: p.step
  }));
}
