/**
 * Water-jet material adapted from the user-supplied Spout shader by P_Malin.
 * Original: https://www.shadertoy.com/view/lsXGzH
 * Retains moving sine-noise surface disturbance, tetrahedral normals and Fresnel
 * shading, plus entry/exit refraction of the live Foundry framebuffer.
 * Straight, side-on jet: no pipe, basin, camera orbit or gravity bend.
 */
import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";
import { ShaderBeamEffect } from "../../rendering/shader/ShaderBeamEffect.js";
import { resolveTexture } from "../../rendering/particle/textures.js";
import { getWaterSplash, waterFoamShader, WaterJetSpray } from "./WaterJetSplash.js";
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

const PARAMETERS = [
  {
    "key": "flowSpeed",
    "uniform": "uFlowSpeed",
    "default": 120,
    "min": 0,
    "max": 600,
    "step": 5
  },
  {
    "key": "turbulence",
    "uniform": "uTurbulence",
    "default": 0.1,
    "min": 0,
    "max": 0.35,
    "step": 0.01
  },
  {
    "key": "rippleSize",
    "uniform": "uRippleSize",
    "default": 24,
    "min": 4,
    "max": 120,
    "step": 1
  },
  {
    "key": "refraction",
    "uniform": "uRefraction",
    "default": 1,
    "min": 0,
    "max": 2,
    "step": 0.05
  },
  {
    "key": "opacity",
    "uniform": "uOpacity",
    "default": 0.95,
    "min": 0.05,
    "max": 1,
    "step": 0.05
  },
  {
    "key": "splashSize",
    "uniform": "uSplashSize",
    "default": 1,
    "min": 0.25,
    "max": 3,
    "step": 0.05
  },
  {
    "key": "splashIntensity",
    "uniform": "uSplashIntensity",
    "default": 1,
    "min": 0,
    "max": 2,
    "step": 0.1
  }
];

const shaderDefinition = {
  name: "shader-water-jet",
  blendMode: "normal",
  pointShader:waterFoamShader,
  defaultConfig: { color:0x51a8ba, alpha:1, splashEnabled:true, ...Object.fromEntries(PARAMETERS.map(p => [p.key,p.default])) },
  defaultBaseLine: { enabled:false },
  vertexShader: `
#version 300 es
precision highp float;
in vec2 aVertexPosition;
in vec2 aUv;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec2 uAxisX;
uniform vec2 uAxisY;
out vec2 vUv;
out vec2 vAxisX;
out vec2 vAxisY;
void main(void) {
  vUv = aUv;
  mat3 transform = projectionMatrix * translationMatrix;
  vAxisX = (transform * vec3(uAxisX, 0.0)).xy * 0.5;
  vAxisY = (transform * vec3(uAxisY, 0.0)).xy * 0.5;
  vec3 position = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
  fragmentShader: `
#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vAxisX;
in vec2 vAxisY;
out vec4 fragmentColor;
uniform sampler2D uBackdrop;
uniform vec2 uBackdropSize;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uDetailColor;
uniform float uAlpha;
uniform float uBeamWidth;
uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;
uniform float uFlowSpeed;
uniform float uTurbulence;
uniform float uRippleSize;
uniform float uOpacity;
uniform float uRefraction;

// Moving water disturbance from Spout / P_Malin. No gravity domain warp.
float Noise(vec2 p) {
  vec2 s=sin(p*0.6345)+sin(p*1.62423);
  return dot(s,vec2(0.125))+0.5;
}
float waterDistance(vec3 p) {
  vec2 domain=vec2((p.x-uTime*uFlowSpeed)/uRippleSize*6.0,p.z/uBeamWidth*30.0);
  // Inward-only perturbation keeps the maximum diameter equal to beam width.
  float radius=uBeamWidth*0.5*(1.0-uTurbulence*Noise(domain));
  return length(p.yz)-radius;
}
vec3 waterNormal(vec3 p) {
  float delta=max(0.002,uBeamWidth*0.002);
  vec3 o1=vec3(delta,-delta,-delta),o2=vec3(-delta,-delta,delta);
  vec3 o3=vec3(-delta,delta,-delta),o4=vec3(delta,delta,delta);
  vec3 n=o1*waterDistance(p+o1)+o2*waterDistance(p+o2)
        +o3*waterDistance(p+o3)+o4*waterDistance(p+o4);
  return n/max(length(n),0.00001);
}
void main(void) {
  float along=uSegmentStartDistance+vUv.x*uSegmentLength;
  float across=(vUv.y-0.5)*uBeamWidth;
  float radius=uBeamWidth*0.5;
  float outerZ=sqrt(max(0.0,radius*radius-across*across));
  float epsilon=max(0.001,uBeamWidth*0.0005);
  // Side-on orthographic camera, perpendicular to the lengthwise X axis.
  vec3 origin=vec3(along,across,outerZ+epsilon*2.0);
  vec3 incident=vec3(0.0,0.0,-1.0);
  float distance=0.0;
  bool hit=false;
  for(int i=0;i<32;i++) {
    float d=waterDistance(origin+incident*distance);
    if(abs(d)<epsilon) { hit=true; break; }
    distance+=max(d*0.45,epsilon*0.5);
    if(distance>2.0*outerZ+epsilon*4.0)break;
  }
  if(!hit) { fragmentColor=vec4(0.0); return; }
  vec3 pos=origin+incident*distance;
  vec3 normal=waterNormal(pos);
  vec3 view=-incident;
  vec3 light=normalize(vec3(-0.2,0.6,0.8));
  float fresnel=0.01+0.99*pow(1.0-clamp(dot(normal,view),0.0,1.0),5.0);
  vec3 halfVector=normalize(light+view);
  float specular=pow(max(0.0,dot(normal,halfVector)),128.0);
  vec3 reflected=reflect(incident,normal);
  float sky=0.25+0.75*smoothstep(-0.4,0.8,reflected.y);
  // Air -> water -> air, with the second surface found inside the same SDF.
  vec3 inside=refract(incident,normal,1.0/1.333);
  float travel=epsilon*6.0;
  vec3 exitPos=pos+inside*travel;
  bool exited=false;
  for(int i=0;i<48;i++) {
    exitPos=pos+inside*travel;
    float d=waterDistance(exitPos);
    if(d>-epsilon) { exited=true; break; }
    travel+=max(-d*0.45,epsilon*0.5);
    if(travel>uBeamWidth*3.0)break;
  }
  vec3 exitNormal=waterNormal(exitPos);
  vec3 outgoing=refract(inside,-exitNormal,1.333);
  // At grazing angles transmission can become total internal reflection.
  float transmission=exited && outgoing.z<-0.05 ? 1.0 : 0.0;
  float floorDistance=max(0.0,(-radius-uBeamWidth*0.2-exitPos.z)/min(outgoing.z,-0.05));
  vec2 displacement=exitPos.xy+outgoing.xy*floorDistance-vec2(along,across);
  displacement=clamp(displacement,vec2(-uBeamWidth),vec2(uBeamWidth))*uRefraction;
  vec2 uv=gl_FragCoord.xy/uBackdropSize;
  vec2 offset=vAxisX*displacement.x+vAxisY*displacement.y;
  vec2 border=0.5/uBackdropSize;
  vec4 background=texture(uBackdrop,clamp(uv+offset,border,1.0-border));
  vec3 transmitted=background.rgb/max(background.a,0.0001);
  float thickness=clamp(travel/uBeamWidth,0.0,2.0);
  vec3 attenuation=1.0/(1.0+(1.0-uColor)*thickness*0.55);
  transmitted*=attenuation;
  float reflectionWeight=mix(1.0,fresnel,transmission);
  vec3 reflection=uDetailColor*(0.12+sky*0.45);
  vec3 rgb=mix(transmitted,reflection,reflectionWeight)+uDetailColor*specular*0.45;
  rgb=clamp(rgb,0.0,1.0);
  float cap=max(0.001,min(uBeamWidth*0.08,uTotalPathLength*0.02));
  float ends=smoothstep(0.0,cap,along)*smoothstep(0.0,cap,uTotalPathLength-along);
  float aa=max(fwidth(across),epsilon);
  float rim=1.0-smoothstep(radius-aa,radius,abs(across));
  float alpha=max(background.a,reflectionWeight)*ends*rim*uOpacity*uAlpha;
  fragmentColor=vec4(rgb*alpha,alpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }) {
    const width=Number(config.width ?? DEFAULT_BEAM_WIDTH);
    const color=config.color ?? this.defaultConfig.color;
    return {
      uTime:0,
      uBackdrop:PIXI.Texture.EMPTY, uBackdropSize:new Float32Array([1,1]),
      uAxisX:new Float32Array([1,0]), uAxisY:new Float32Array([0,1]),
      uColor:new Float32Array(colorToVec3(color)),
      uDetailColor:new Float32Array(colorToVec3(config.detailColorHex ?? color)),
      uAlpha:clampNumber(config.alpha,0,1,1),
      uBeamWidth:Number.isFinite(width) && width>0 ? width : DEFAULT_BEAM_WIDTH,
      uSegmentStartDistance:0, uSegmentLength:1, uTotalPathLength:1,
      ...Object.fromEntries(PARAMETERS.map(p => [p.uniform,clampNumber(config[p.key],p.min,p.max,p.default)]))
    };
  }
};

/** Capture immediately before each water draw, never the texture being rendered into. */
class WaterJetBeamEffect extends ShaderBeamEffect {
  async create() {
    if (this.destroyed || this.root) return this;
    try {
      const texture=this.config.splashEnabled !== false && this.config.splashIntensity > 0
        ? await resolveTexture("bubble",8) : null;
      if (this.destroyed) return this;
      this.spray=texture ? new WaterJetSpray(texture) : null;
      return await super.create();
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  update() {
    super.update();
    if (this.destroyed) return;
    for (const { mesh, role } of this.records.values()) {
      if (role !== "body") continue;
      if (mesh.waterBackdropRender) continue;
      const render=mesh.render;
      mesh.waterBackdropRender=true;
      mesh.render=function(renderer) {
        if (!this.visible || !this.renderable || this.worldAlpha<=0) return;
        renderer.batch.flush();
        const backdrop=canvas.snapshot.getFramebufferTexture(renderer);
        const uniforms=this.shader.uniforms;
        uniforms.uBackdrop=backdrop;
        uniforms.uBackdropSize[0]=backdrop.baseTexture.realWidth;
        uniforms.uBackdropSize[1]=backdrop.baseTexture.realHeight;
        render.call(this,renderer);
      };
    }
    this.spray?.update(this.root,getWaterSplash(this.path,this.config),this.config,
      (performance.now()-this.startTime)/1000);
  }

  destroy() {
    super.destroy();
    this.spray=null;
  }
}

export class WaterJetShaderStyle extends ShaderBeamStyle {
  static id=shaderDefinition.name;
  static label="Water Jet Shader";
  static shaderDefinition=shaderDefinition;
  static supportsPathUpdates=true;
  static supportsDetailColor=true;
  static editorLabel="foundry-beams.WaterJet.Title";
  static editorToggles=[{
    path:"shader.splashEnabled", label:"foundry-beams.WaterJet.splashEnabled",
    hint:"foundry-beams.WaterJet.splashEnabledHint"
  }];
  static editorNumbers=PARAMETERS.map(p => ({
    path:`shader.${p.key}`, label:`foundry-beams.WaterJet.${p.key}`,
    hint:`foundry-beams.WaterJet.${p.key}Hint`, min:p.min, max:p.max, step:p.step
  }));

  static createEffect(context) {
    return new WaterJetBeamEffect({ ...context, styleClass:this });
  }

  static getPointEffects({ path, config }) {
    const splash=getWaterSplash(path,config);
    return splash ? [splash] : [];
  }

  static getSegmentDrawing({ segment, config }) {
    const [a,b,,d]=segment.rectangle;
    const length=Math.max(segment.length,0.001);
    const width=Math.max(Number(config.width),0.001);
    return { rectangle:segment.rectangle, uniforms:{
      uAxisX:new Float32Array([(b.x-a.x)/length,(b.y-a.y)/length]),
      uAxisY:new Float32Array([(d.x-a.x)/width,(d.y-a.y)/width])
    } };
  }

  static resolveConfig(context) {
    const config=super.resolveConfig(context);
    // The CPU droplet pool and GPU water use the same material limits.
    for (const p of PARAMETERS) {
      const value=Number(config[p.key]);
      config[p.key]=Number.isFinite(value) ? Math.min(p.max,Math.max(p.min,value)) : p.default;
    }
    return { ...config, detailColorHex:context.beam.style?.config?.detailColorHex ?? null };
  }
}
