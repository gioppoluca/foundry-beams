/**
 * Adapted from Rhodium liquid carbon by Jochen "Virgill" Feldkoetter / Alcatraz.
 * Original: https://www.shadertoy.com/view/llK3Dy
 * Source mirror: https://danger.academy/Shader-Gallery/data/shaders/llK3Dy.json
 * CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0/
 * Changes: beam-local orthographic projection, continuous rotation, transparent
 * compositing, configured colors, stable glow and a native PIXI depth-blur pass. No camera shake.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { ShaderBeamEffect } from "../../rendering/shader/ShaderBeamEffect.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  {
    "key": "speed",
    "uniform": "uSpeed",
    "default": 1,
    "min": 0,
    "max": 5,
    "step": 0.1
  },
  {
    "key": "rotationSpeed",
    "uniform": "uRotationSpeed",
    "default": 1,
    "min": -3,
    "max": 3,
    "step": 0.1
  },
  {
    "key": "twist",
    "uniform": "uTwist",
    "default": 0.4,
    "min": 0,
    "max": 2,
    "step": 0.05
  },
  {
    "key": "distortion",
    "uniform": "uDistortion",
    "default": 0.4,
    "min": 0,
    "max": 0.8,
    "step": 0.05
  },
  {
    "key": "noiseScale",
    "uniform": "uNoiseScale",
    "default": 8,
    "min": 2,
    "max": 16,
    "step": 0.5
  },
  {
    "key": "glow",
    "uniform": "uGlow",
    "default": 1,
    "min": 0,
    "max": 3,
    "step": 0.1
  },
  {
    "key": "refraction",
    "uniform": "uRefraction",
    "default": 0.9,
    "min": 0.5,
    "max": 1,
    "step": 0.01
  },
  {
    "key": "softness",
    "uniform": "uSoftness",
    "default": 0.35,
    "min": 0,
    "max": 2,
    "step": 0.05
  }
];

const shaderDefinition = {
  name: "shader-rhodium",
  blendMode: "normal",
  defaultConfig: { color: 0xff4010, alpha: 1, ...Object.fromEntries(PARAMETERS.map(p => [p.key,p.default])) },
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
uniform float uRotationSpeed;
uniform float uTwist;
uniform float uDistortion;
uniform float uNoiseScale;
uniform float uGlow;
uniform float uRefraction;
#define time (uTime*uSpeed)
float sdBox(vec3 p,vec3 b)
{
  vec3 d=abs(p)-b;
  return min(max(d.x,max(d.y,d.z)),0.)+length(max(d,0.));
}

// rotation
void pR(inout vec2 p,float a) 
{
	p=cos(a)*p+sin(a)*vec2(p.y,-p.x);
}

// 3D noise function (IQ)
float noise(vec3 p)
{
	vec3 ip=floor(p);
    p-=ip; 
    vec3 s=vec3(7,157,113);
    vec4 h=vec4(0.,s.yz,s.y+s.z)+dot(ip,s);
    p=p*p*(3.-2.*p); 
    h=mix(fract(sin(h)*43758.5),fract(sin(h+s.x)*43758.5),p.x);
    h.xy=mix(h.xz,h.yw,p.y);
    return mix(h.x,h.y,p.z); 
}

float map(vec3 p)
{	
	p.z-=1.0;
    p*=0.9;
    pR(p.yz,uRotationSpeed*time+uTwist*p.x);
    return sdBox(p+vec3(0,sin(1.6*time),0),vec3(100000.0, 0.05, 1.2))-uDistortion*noise(uNoiseScale*p+vec3(0.0,0.0,time*0.7));
}

//	normal calculation
vec3 calcNormal(vec3 pos)
{
    float eps=0.0001;
	float d=map(pos);
	vec3 gradient=vec3(map(pos+vec3(eps,0,0))-d,map(pos+vec3(0,eps,0))-d,map(pos+vec3(0,0,eps))-d);
    return gradient / max(length(gradient), 0.00001);
}


// 	standard sphere tracing inside and outside
float castRayx(vec3 ro,vec3 rd) 
{
    float function_sign=(map(ro)<0.)?-1.:1.;
    float precis=.0001;
    float h=precis*2.;
    float t=0.;
	for(int i=0;i<120;i++) 
	{
        if(abs(h)<precis||t>12.)break;
		h=function_sign*map(ro+rd*t);
        t+=max(h, 0.00005);
	}
    return t;
}

// 	refraction
float refr(vec3 pos,vec3 lig,vec3 dir,vec3 nor,float angle,out float t2, out vec3 nor2)
{
    float h=0.;
    t2=2.;
	vec3 dir2=refract(dir,nor,angle);  
 	for(int i=0;i<50;i++) 
	{
		if(abs(h)>3.) break;
		h=map(pos+dir2*t2);
		t2-=h;
	}
    nor2=calcNormal(pos+dir2*t2);
    return(.5*clamp(dot(-lig,nor2),0.,1.)+pow(max(dot(reflect(dir2,nor2),lig),0.),8.));
}

//	softshadow 
float softshadow(vec3 ro,vec3 rd) 
{
    float sh=1.;
    float t=.02;
    float h=.0;
    for(int i=0;i<22;i++)  
	{
        if(t>20.)continue;
        h=map(ro+rd*t);
        sh=min(sh,4.*h/max(t,0.001));
        t+=max(h,0.002);
    }
    return sh;
}


void main(void) {
  float along=uSegmentStartDistance+vUv.x*uSegmentLength;
  // Orthographic rays keep the object anchored and its noise continuous along bends.
  vec3 org=vec3(along*4.0/uBeamWidth, (vUv.y-0.5)*5.5, -3.0);
  vec3 dir=vec3(0.0,0.0,1.0);
  vec3 lig=normalize(vec3(0.2,6.0,0.5));
  float t=castRayx(org,dir);
  float depth=clamp(1.0-0.09*t,0.0,1.0);
  float surface=0.0;
  vec3 nor2=vec3(0.0);
  if(t<12.0) {
    vec3 pos=org+dir*t;
    vec3 nor=calcNormal(pos);
    float lighting=max(dot(lig,nor),0.0)+pow(max(dot(reflect(dir,nor),lig),0.0),16.0);
    lighting*=clamp(softshadow(pos,lig),0.0,1.0);
    float thickness;
    lighting+=refr(pos,lig,dir,nor,uRefraction,thickness,nor2)*depth;
    lighting-=clamp(0.1*thickness,0.0,1.0);
    surface=max(lighting,0.0)*depth;
  }
  float T=1.0;
  // Constant density removes the global brightness breathing; rotation still animates local highlights.
  float intensity=0.05;
  vec3 samplePoint=org;
  for(int i=0;i<128;i++) {
    float nebula=noise(samplePoint+time*0.25);
    float density=intensity-map(samplePoint+0.5*nor2)*nebula;
    if(density>0.0) {
      T*=max(0.0,1.0-density*100.0/128.0);
      if(T<=0.0)break;
    }
    samplePoint+=dir*0.078;
  }
  // Remove the reference's nonzero background so the map remains visible outside the beam.
  float glow=max(0.0,exp(4.0*(0.5-clamp(T,0.0,1.5))-0.8)-exp(-2.8));
  // Compress energies before storing them so byte targets never clip away detail.
  float emission=glow*uGlow;
  emission=emission/(1.0+emission);
  float highlight=surface/(1.0+surface);
  // Carbon remains readable on pale maps independently of its emitted brightness.
  float coverage=max(t<12.0 ? 0.96 : 0.0,emission*0.65);
  float cap=max(0.001,min(uBeamWidth*0.15,uTotalPathLength*0.02));
  float ends=smoothstep(0.0,cap,along)*smoothstep(0.0,cap,uTotalPathLength-along);
  float border=1.0-smoothstep(0.88,1.0,abs(vUv.y*2.0-1.0));
  // Offscreen channels: emission, surface highlight, depth, geometric coverage.
  // Final color and opacity are reconstructed only by the second pass.
  fragmentColor=vec4(emission,highlight,clamp(abs(0.67-depth)*2.0,0.0,1.0),coverage*ends*border*uAlpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width=Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color=config.color ?? this.defaultConfig.color;
    return {
      uTime: 0,
      uColor: new Float32Array(colorToVec3(color)),
      uDetailColor: new Float32Array(colorToVec3(config.detailColorHex ?? color)),
      uAlpha: clampNumber(config.alpha,0,1,1),
      uBeamWidth: Number.isFinite(width) && width>0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance: 0, uSegmentLength: 1, uTotalPathLength: 1,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform,clampNumber(config[p.key],p.min,p.max,p.default)]))
    };
  }
};

const depthBlurFragment = `
precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec4 inputSize;
uniform vec4 inputClamp;
uniform float uSoftness;
uniform vec3 uColor;
uniform vec3 uDetailColor;
void main(void) {
  float depth=texture2D(uSampler,vTextureCoord).b;
  float radius=1.0;
  vec2 angle=vec2(0.0,depth);
  mat2 rotation=mat2(cos(2.399),sin(2.399),-sin(2.399),cos(2.399));
  vec2 sum=vec2(0.0);
  float coverage=0.0;
  for(int j=0;j<80;j++) {
    radius+=1.0/radius;
    angle=rotation*angle;
    vec2 uv=clamp(vTextureCoord+inputSize.zw*(radius-1.0)*angle*uSoftness,inputClamp.xy,inputClamp.zw);
    vec4 sampleData=texture2D(uSampler,uv);
    sum+=sampleData.rg*sampleData.a;
    coverage+=sampleData.a;
  }
  vec2 energy=sum/max(coverage,0.0001);
  energy=sqrt(max(energy,vec2(0.0)));
  vec3 radiance=uColor*(0.035+2.2*energy.x)+uDetailColor*(1.6*energy.y);
  // A hue-preserving shoulder avoids white clipping during bright viewing angles.
  float peak=max(radiance.r,max(radiance.g,radiance.b));
  vec3 rgb=radiance/(1.0+peak);
  float alpha=clamp(coverage/80.0,0.0,1.0);
  gl_FragColor=vec4(rgb*alpha,alpha);
}
`;

/** Per-segment data passes followed by depth blur and normal-alpha compositing. */
class RhodiumBeamEffect extends ShaderBeamEffect {
  async create() {
    if (this.destroyed || this.root) return this;
    try {
      await super.create();
      const value=Number(this.config.softness);
      const softness=Number.isFinite(value) ? Math.min(2,Math.max(0,value)) : 0.35;
      const { uColor, uDetailColor }=this.meshes[0].shader.uniforms;
      this.depthFilter=new PIXI.Filter(undefined,depthBlurFragment,{ uSoftness: softness, uColor, uDetailColor });
      this.depthFilter.padding=Math.ceil(12*softness);
      this.depthFilter.blendMode=PIXI.BLEND_MODES.NORMAL;
      this.update();
      return this;
    } catch(error) {
      this.destroy();
      throw error;
    }
  }

  update() {
    super.update();
    // Each segment's data stays in its filter target; overlapping segments composite normally.
    for (const mesh of this.meshes) {
      mesh.blendMode=PIXI.BLEND_MODES.NONE;
      if (this.depthFilter && mesh.filters?.[0] !== this.depthFilter) mesh.filters=[this.depthFilter];
    }
  }

  destroy() {
    for (const mesh of this.meshes) mesh.filters=null;
    this.depthFilter?.destroy();
    this.depthFilter=null;
    super.destroy();
  }
}

export class RhodiumShaderStyle extends ShaderBeamStyle {
  static id=shaderDefinition.name;
  static label="Rhodium Liquid Carbon Shader";
  static shaderDefinition=shaderDefinition;
  static supportsPathUpdates=true;
  static supportsDetailColor=true;
  static editorLabel="foundry-beams.Rhodium.Title";
  static editorNumbers=PARAMETERS.map(p => ({
    path: `shader.${p.key}`, label: `foundry-beams.Rhodium.${p.key}`,
    hint: `foundry-beams.Rhodium.${p.key}Hint`, min:p.min, max:p.max, step:p.step
  }));

  static resolveConfig(context) {
    return { ...super.resolveConfig(context), detailColorHex:context.beam.style?.config?.detailColorHex ?? null };
  }

  static createEffect(context) {
    return new RhodiumBeamEffect({ ...context, styleClass:this });
  }
}
