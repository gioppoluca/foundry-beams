/**
 * Rocky chasm inspired by Shane's user-supplied Cave Entrance shader.
 * Retains its layered sine/cosine rock function; replaces the flying camera and
 * cave field with a fixed overhead height profile around a complete beam path.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { RockyChasmBeamEffect } from "./RockyChasmBeamEffect.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  { "key":"rockScale", "uniform":"uRockScale", "default":72, "min":8, "max":240, "step":1 },
  { "key":"roughness", "uniform":"uRoughness", "default":0.85, "min":0, "max":1, "step":0.05 },
  { "key":"opening", "uniform":"uOpening", "default":0.95, "min":0.1, "max":1, "step":0.05 },
  { "key":"bankWidth", "uniform":"uBankWidth", "default":0.22, "min":0.06, "max":0.35, "step":0.01 },
  { "key":"depth", "uniform":"uDepth", "default":1, "min":0.2, "max":3, "step":0.1 },
  { "key":"breakDuration", "uniform":"uBreakDuration", "default":8, "min":0, "max":120, "step":0.5 },
  { "key":"seed", "uniform":"uSeed", "default":17, "min":0, "max":1000, "step":1 },
  { "key":"debrisAmount", "uniform":"uDebrisAmount", "default":0.45, "min":0, "max":1, "step":0.05 },
  { "key":"debrisSpeed", "uniform":"uDebrisSpeed", "default":1, "min":0.1, "max":3, "step":0.1 }
];

const shaderDefinition = {
  name:"shader-rocky-chasm",
  defaultConfig:{ color:0x9b8b73, alpha:1, ...Object.fromEntries(PARAMETERS.map(p => [p.key,p.default])) },
  defaultBaseLine:{ enabled:false },
  vertexShader: `
#version 300 es
precision highp float;
in vec2 aVertexPosition;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
out vec2 vWorld;
void main(void) {
  vWorld=aVertexPosition;
  vec3 position=projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0);
  gl_Position=vec4(position.xy,0.0,1.0);
}
`,
  fragmentShader: `
#version 300 es
precision highp float;
precision highp int;
in vec2 vWorld;
out vec4 fragmentColor;
uniform highp sampler2D uPath;
uniform sampler2D uRock;
uniform int uSegmentCount;
uniform float uTime;
uniform float uBeamWidth;
uniform float uAlpha;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform float uRockScale;
uniform float uRoughness;
uniform float uOpening;
uniform float uBankWidth;
uniform float uDepth;
uniform float uBreakDuration;
uniform float uSeed;
uniform float uDebrisAmount;
uniform float uDebrisSpeed;

float hash(vec2 p) {
  p+=vec2(uSeed*0.731,uSeed*0.193);
  vec3 p3=fract(p.xyx*0.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p) {
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
// Layered rock relief from Cave Entrance / Shane, independent of time.
float surfFunc(vec3 p) {
  vec3 t=sin(p.yzx+cos(p.zxy+0.785));
  float res=dot(t+1.0,vec3(0.166));
  p=p*2.5+(t*0.5-0.5)*3.14159265;
  t=sin(p.yzx+cos(p.zxy+0.785));
  res+=dot(t+1.0,vec3(0.166))*0.5;
  p=p*3.5+(t*0.5-0.5)*3.14159265;
  t=sin(p+cos(p+0.785));
  res+=(1.0-abs(dot(t,vec3(0.333))))*0.15;
  return res/1.65;
}
float bankRadius(vec2 center,vec2 outward,float opening) {
  vec2 q=(center+outward*uBeamWidth*0.33)/uRockScale;
  float large=noise(q*0.9),middle=noise(q*2.8+13.2);
  float small=abs(2.0*noise(q*7.1+31.7)-1.0);
  return uBeamWidth*(0.31+uRoughness*((large-0.5)*0.18+(middle-0.5)*0.09+(small-0.5)*0.04))*opening;
}
// Texture supplied by the user. Crop in UV space: white preview dividers at
// columns 61/62 and 224/225 must not appear on the rock. Asset bytes stay intact.
vec3 stone(vec2 uv) {
  vec2 tile=1.0-abs(mod(uv,2.0)-1.0);
  vec2 atlas=vec2((63.5+tile.x*160.0)/287.0,(0.5+tile.y*160.0)/161.0);
  return textureLod(uRock,atlas,0.0).rgb;
}
vec3 triplanar(vec3 p,vec3 n) {
  vec3 weights=max(abs(n)-0.2,0.001);
  weights/=weights.x+weights.y+weights.z;
  return stone(p.yz)*weights.x+stone(p.zx)*weights.y+stone(p.xy)*weights.z;
}
vec2 gradient(float height) {
  vec2 dx=dFdx(vWorld),dy=dFdy(vWorld);
  float det=dx.x*dy.y-dx.y*dy.x;
  float safeDet=abs(det)>0.0000001 ? det : (det<0.0 ? -0.0000001 : 0.0000001);
  return vec2(dFdx(height)*dy.y-dFdy(height)*dx.y,
              dFdy(height)*dx.x-dFdx(height)*dy.x)/safeDet;
}
void main(void) {
  float progress=uBreakDuration>0.0 ? clamp(uTime/uBreakDuration,0.0,1.0) : 1.0;
  float opening=uOpening*smoothstep(0.0,1.0,progress);
  float reveal=smoothstep(0.0,0.08,progress);
  float field=1e20;
  int winner=0;
  vec2 tangent=vec2(1.0,0.0);
  float along=0.0;
  for(int i=0;i<uSegmentCount;i++) {
    vec4 line=texelFetch(uPath,ivec2(i,0),0);
    vec4 metric=texelFetch(uPath,ivec2(i,1),0);
    vec2 delta=line.zw-line.xy;
    float segmentLength=max(metric.y,0.0001);
    vec2 direction=delta/segmentLength;
    float projection=dot(vWorld-line.xy,direction);
    float fraction=clamp(projection/segmentLength,0.0,1.0);
    vec2 center=line.xy+delta*fraction;
    vec2 normal=vec2(-direction.y,direction.x);
    float side=dot(vWorld-center,normal)<0.0 ? -1.0 : 1.0;
    float distance=length(vWorld-center)-bankRadius(center,normal*side,opening);
    float cap=uBeamWidth*(0.03+0.16*noise(vWorld/uRockScale*2.7+19.3));
    if(i==0)distance=max(distance,cap-projection);
    if(i==uSegmentCount-1)distance=max(distance,projection-segmentLength+cap);
    if(distance<field) {
      field=distance;winner=i;tangent=direction;
      along=metric.x+fraction*segmentLength;
    }
  }
  float lip=uBeamWidth*0.02;
  float bank=uBeamWidth*uBankWidth;
  float q=clamp(-field/bank,0.0,1.0);
  float baseHeight=-uBeamWidth*uDepth*0.45*pow(q,1.25);
  vec3 rockPosition=vec3(vWorld,baseHeight)/uRockScale+vec3(uSeed*0.13);
  float rock=surfFunc(rockPosition*3.0);
  float height=baseHeight+(rock-0.5)*bank*1.1*sin(q*3.14159265)
    +uBeamWidth*0.006*(0.4+rock*0.8)*exp(-field*field/max(lip*lip,0.0001));
  vec3 normal=normalize(vec3(-gradient(height),1.0));
  vec3 tex=triplanar(vec3(vWorld,height)/uRockScale,normal);
  float grain=dot(tex,vec3(0.299,0.587,0.114));
  normal=normalize(vec3(-gradient(height+grain*uRockScale*0.035),1.0));
  // Fixed world-space illumination. Geometry, rock and light never animate.
  vec3 light=normalize(vec3(-0.45,-0.65,1.0));
  float diffuse=max(0.0,dot(normal,light));
  float specular=pow(max(0.0,dot(normal,normalize(light+vec3(0,0,1)))),12.0);
  float occlusion=(0.5+0.5*smoothstep(0.12,0.65,rock))*exp(-q*(1.3+uDepth*0.8));
  float floorFade=1.0-smoothstep(0.72,1.0,q);
  vec3 material=uColor*(0.4+tex*0.9);
  vec3 rgb=(material*(0.3+diffuse*0.85)+uDetailColor*specular*0.12)*occlusion*floorFade;
  float aa=max(0.35,fwidth(field));
  float coverage=(1.0-smoothstep(lip-aa,lip+aa,field))*reveal;

  // Deterministic chips detach from the same bank function and sink inward.
  if(uDebrisAmount>0.0 && field<0.0 && progress>0.15) {
    vec4 line=texelFetch(uPath,ivec2(winner,0),0);
    vec4 metric=texelFetch(uPath,ivec2(winner,1),0);
    vec2 normal2=vec2(-tangent.y,tangent.x);
    float spacing=max(10.0,uRockScale*0.65);
    float bin=floor(along/spacing);
    for(int k=-1;k<=1;k++) {
      for(int s=0;s<2;s++) {
        vec2 id=vec2(bin+float(k),float(s)+201.0);
        float random=hash(id);
        if(random>=uDebrisAmount)continue;
        float anchorAlong=(bin+float(k)+0.2+hash(id+7.0)*0.6)*spacing;
        float fraction=(anchorAlong-metric.x)/max(metric.y,0.0001);
        if(fraction<0.0 || fraction>1.0)continue;
        vec2 anchor=mix(line.xy,line.zw,fraction);
        float side=s==0 ? -1.0 : 1.0;
        float clock=uTime*uDebrisSpeed*(0.32+0.18*random)+hash(id+13.0);
        float phase=fract(clock),variation=hash(id+floor(clock)*13.0);
        float radius=bankRadius(anchor,normal2*side,opening);
        vec2 center=anchor+normal2*side*radius*(1.0-0.85*phase*phase)
          +tangent*(variation-0.5)*spacing*0.3*phase;
        float size=min(uRockScale*0.12,uBeamWidth*0.055)*(0.5+variation*0.65)*(1.0-phase*0.87);
        float angle=variation*6.28318+phase*(random-0.5)*5.0;
        vec2 p=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*(vWorld-center);
        float d=max(abs(p.x)*0.85+abs(p.y)*0.45,abs(p.y))-size;
        float chip=(1.0-smoothstep(-aa,aa,d))*smoothstep(0.0,0.08,phase)
          *(1.0-smoothstep(0.7,1.0,phase))*smoothstep(0.15,0.35,progress);
        rgb=mix(rgb,uColor*(0.85-phase*0.75),chip);
      }
    }
  }
  float alpha=coverage*uAlpha;
  fragmentColor=vec4(clamp(rgb,0.0,1.0)*alpha,alpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width=Number(config.width ?? DEFAULT_BEAM_WIDTH);
    return {
      uTime:0, uPath:PIXI.Texture.EMPTY, uRock:PIXI.Texture.EMPTY, uSegmentCount:0,
      uBeamWidth:Number.isFinite(width) && width>0 ? width : DEFAULT_BEAM_WIDTH,
      uAlpha:clampNumber(config.alpha,0,1,1),
      uColor:new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
      uDetailColor:new Float32Array(colorToVec3(config.detailColorHex ?? config.color ?? this.defaultConfig.color)),
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform,clampNumber(config[p.key],p.min,p.max,p.default)]))
    };
  }
};

export class RockyChasmShaderStyle extends ShaderBeamStyle {
  static id=shaderDefinition.name;
  static label="Rocky Chasm Shader";
  static shaderDefinition=shaderDefinition;
  static supportsPathUpdates=true;
  static supportsDetailColor=true;
  static editorLabel="foundry-beams.RockyChasm.Title";
  static editorNumbers=PARAMETERS.map(p => ({
    path:`shader.${p.key}`, label:`foundry-beams.RockyChasm.${p.key}`,
    hint:`foundry-beams.RockyChasm.${p.key}Hint`, min:p.min, max:p.max, step:p.step
  }));

  static resolveConfig(context) {
    return { ...super.resolveConfig(context), detailColorHex:context.beam.style?.config?.detailColorHex ?? null };
  }

  static createEffect(context) {
    return new RockyChasmBeamEffect({ ...context, styleClass:this });
  }
}
