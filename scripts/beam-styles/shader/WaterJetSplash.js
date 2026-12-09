/** Terminal foam and a bounded PIXI droplet pool, owned by the water shader. */
import { DEFAULT_BEAM_WIDTH } from "../../utils/constants.js";

/** Use only the final leg: optical contacts which continue the ray are not impacts. */
export function getWaterSplash(path, config) {
  if (config.splashEnabled === false || !(config.splashIntensity > 0)) return null;
  const segment=path?.segments?.at(-1);
  if (!segment?.end || !(segment.length > 0)) return null;
  const contact=segment.collision;
  if (contact?.reflected || contact?.deflected) return null;
  // Bounds are a clipping limit, not a physical surface on which to make foam.
  if (contact?.edgeType === "outerBounds") return null;
  const direction={ x:Math.cos(segment.direction), y:Math.sin(segment.direction) };
  const wall=Boolean(contact?.surfaceNormal && contact.edgeType === "wall");
  const normal=wall ? contact.surfaceNormal : direction;
  const tangent={ x:normal.y, y:-normal.x };
  const width=Number(config.width ?? DEFAULT_BEAM_WIDTH);
  return {
    key:"water-splash", role:"foam", center:segment.end, normal, tangent, wall,
    width, extent:width*config.splashSize*1.25,
    skew:wall ? direction.x*tangent.x+direction.y*tangent.y : 0
  };
}

export const waterFoamShader = {
  blendMode:"normal",
  vertexShader: `
#version 300 es
precision highp float;
in vec2 aVertexPosition;
in vec2 aUv;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
out vec2 vUv;
void main(void) {
  vUv=aUv;
  vec3 position=projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0);
  gl_Position=vec4(position.xy,0.0,1.0);
}
`,
  fragmentShader: `
#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragmentColor;
uniform float uTime;
uniform float uFlowSpeed;
uniform float uWall;
uniform float uSkew;
uniform float uIntensity;
uniform float uAlpha;
uniform vec3 uColor;
uniform vec3 uDetailColor;
float hash(vec2 p) {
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
void main(void) {
  vec2 p=vUv*2.0-1.0;
  // +Y faces away from the wall, or forward for a free jet. Never cross the wall.
  if (uWall>0.5 && p.y<0.0) { fragmentColor=vec4(0.0); return; }
  float t=uTime*uFlowSpeed/120.0;
  vec2 q=mix(vec2(p.x*1.75,(p.y-0.25)*1.45),
             vec2(p.x-uSkew*p.y*0.9,(p.y-0.16)*3.2),uWall);
  float n=noise(p*9.0+vec2(t*0.6,-t*1.5));
  float edge=length(q)+(n-0.5)*0.22;
  float mask=1.0-smoothstep(0.72,0.95,edge);
  mask*=smoothstep(-0.25,-0.15,p.y);
  vec2 flow=p*19.0-vec2(uSkew*t,t*2.2);
  float ridges=1.0-smoothstep(0.035,0.16,abs(noise(flow)-0.5));
  float flecks=smoothstep(0.6,0.83,noise(p*47.0-vec2(t*0.3,t*2.8)));
  float contact=exp(-dot(vec2(p.x*3.0,p.y*11.0),vec2(p.x*3.0,p.y*11.0)));
  float alpha=clamp((0.08+0.43*ridges+0.25*flecks+0.4*contact)*mask*uIntensity*uAlpha,0.0,1.0);
  vec3 rgb=mix(uColor,uDetailColor,clamp(0.3+0.55*ridges+0.15*contact,0.0,1.0));
  fragmentColor=vec4(rgb*alpha,alpha);
}
`,
  buildUniforms(config, { colorToVec3, clampNumber }, point) {
    return {
      uTime:0, uFlowSpeed:clampNumber(config.flowSpeed,0,600,120),
      uWall:point.wall ? 1 : 0, uSkew:point.skew,
      uIntensity:clampNumber(config.splashIntensity,0,2,1),
      uAlpha:clampNumber(config.alpha,0,1,1)*clampNumber(config.opacity,0.05,1,0.95),
      uColor:new Float32Array(colorToVec3(config.color)),
      uDetailColor:new Float32Array(colorToVec3(config.detailColorHex ?? config.color))
    };
  }
};

/** Analytical lifetimes keep a small sprite pool animated on the existing beam clock. */
export class WaterJetSpray {
  constructor(texture) {
    this.texture=texture;
    this.particles=[];
    this.container=null;
  }

  update(root, splash, config, seconds) {
    const count=splash ? Math.ceil(32*config.splashIntensity) : 0;
    if (!count) {
      this.container?.parent?.removeChild(this.container);
      this.container?.destroy({ children:true, texture:false, baseTexture:false });
      this.container=null;
      this.particles=[];
      return;
    }
    if (!this.container) {
      this.container=new PIXI.Container();
      this.container.name="foundry-beams.water-droplets";
    }
    // Path reconciliation reorders its shader meshes; keep droplets above their foam.
    if (root.children.at(-1)!==this.container) root.addChild(this.container);
    while (this.particles.length<count) {
      const sprite=new PIXI.Sprite(this.texture);
      sprite.anchor.set(0.5);
      sprite.blendMode=PIXI.BLEND_MODES.NORMAL;
      this.particles.push(sprite);
      this.container.addChild(sprite);
    }
    while (this.particles.length>count) this.particles.pop().destroy();
    const time=seconds*config.flowSpeed/120;
    const main=toColor(config.color),detail=toColor(config.detailColorHex ?? config.color);
    for (let i=0;i<count;i++) {
      const sprite=this.particles[i];
      const lifetime=0.45+random(i+1)*0.5;
      const clock=time/lifetime+random(i+11);
      const age=clock-Math.floor(clock), seed=i+Math.floor(clock)*137;
      const side=random(seed+21)*2-1;
      const vx=splash.wall ? side*0.85+splash.skew*0.8 : side*0.36;
      const vy=splash.wall ? 0.18+random(seed+41)*0.34 : 0.55+random(seed+41)*0.45;
      const travel=(1-Math.exp(-age*2.4))/0.91;
      const x=(random(seed+61)-0.5)*splash.width*0.65+vx*travel*splash.extent*1.25;
      const y=vy*travel*splash.extent*1.35;
      const dx=splash.tangent.x*vx+splash.normal.x*vy;
      const dy=splash.tangent.y*vx+splash.normal.y*vy;
      sprite.rotation=Math.atan2(dy,dx);
      const size=splash.width*config.splashSize*(0.018+random(seed+81)*0.035)*(1-age*0.65);
      sprite.width=size*(1.3+(1-age)*1.4);
      sprite.height=size*0.8;
      // Entire sprite quad stays on the incident side of the impact plane.
      const angle=sprite.rotation-Math.atan2(splash.normal.y,splash.normal.x);
      const clearance=(Math.abs(Math.cos(angle))*sprite.width+Math.abs(Math.sin(angle))*sprite.height)*0.5;
      const depth=splash.wall ? Math.max(clearance,y) : y;
      sprite.position.set(splash.center.x+splash.tangent.x*x+splash.normal.x*depth,
                          splash.center.y+splash.tangent.y*x+splash.normal.y*depth);
      sprite.alpha=Math.min(1,age*14)*Math.pow(1-age,1.5)*config.alpha*config.opacity;
      sprite.tint=mixColor(main,detail,0.25+random(seed+101)*0.65);
    }
  }
}

/** Stable birth variations change each cycle without storing individual simulation state. */
function random(seed) {
  const value=Math.sin(seed*127.1+311.7)*43758.5453;
  return value-Math.floor(value);
}
const toColor=value => typeof value === "string" ? parseInt(value.replace("#",""),16) : Number(value);
function mixColor(a,b,t) {
  return (Math.round((a>>16&255)*(1-t)+(b>>16&255)*t)<<16)
    | (Math.round((a>>8&255)*(1-t)+(b>>8&255)*t)<<8)
    | Math.round((a&255)*(1-t)+(b&255)*t);
}
