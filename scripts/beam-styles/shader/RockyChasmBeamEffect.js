/** One union field covers the whole polyline, including overlaps and optical bends. */
import { BaseBeamEffect } from "../../rendering/BaseBeamEffect.js";
import { BeamCanvas } from "../../rendering/BeamCanvas.js";
import { MODULE_ID } from "../../utils/constants.js";

export class RockyChasmBeamEffect extends BaseBeamEffect {
  constructor(context) {
    super(context);
    this.mesh=null;
    this.pathTexture=null;
    this.pathData=null;
    this.ticker=null;
  }

  async create() {
    if (this.destroyed || this.root) return this;
    try {
      const rock=await foundry.canvas.loadTexture(`modules/${MODULE_ID}/textures/rocky-chasm/rock.webp`);
      if (this.destroyed) return this;
      if (!(rock instanceof PIXI.Texture)) throw new Error("Rocky Chasm rock texture unavailable.");
      const def=this.styleClass.shaderDefinition;
      const uniforms=def.buildUniforms(this.config,{ colorToVec3, clampNumber });
      uniforms.uRock=rock;
      const geometry=new PIXI.Geometry().addAttribute("aVertexPosition",new Float32Array(8),2)
        .addIndex([0,1,2,0,2,3]);
      this.mesh=new PIXI.Mesh(geometry,new PIXI.Shader(PIXI.Program.from(def.vertexShader,def.fragmentShader),uniforms));
      this.mesh.blendMode=PIXI.BLEND_MODES.NORMAL;
      this.root=BeamCanvas.createRoot({ id:this.id+".rocky-chasm", elevation:Number(this.config.elevation) });
      this.mesh.object=this.root.object;
      this.root.addChild(this.mesh);
      this.startTime=performance.now();
      this.updatePath(this.context);
      this.appearanceKey=JSON.stringify(this.config);
      this.ticker=this.update.bind(this);
      canvas.app.ticker.add(this.ticker);
      return this;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** Upload path coordinates only when the runtime supplies a new prepared pose. */
  updatePath(context) {
    if (this.destroyed) return;
    this._setContext(context);
    if (!this.root) return;
    const segments=this.path?.segments ?? [];
    if (!segments.length) throw new Error("Rocky Chasm requires a nonempty beam path.");
    const count=segments.length;
    const resized=this.pathData?.length!==count*8;
    if (resized) this.pathData=new Float32Array(count*8);
    let distance=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for (let i=0;i<count;i++) {
      const { start,end,length }=segments[i];
      this.pathData.set([start.x,start.y,end.x,end.y],i*4);
      this.pathData.set([distance,length,0,0],(count+i)*4);
      distance+=length;
      minX=Math.min(minX,start.x,end.x);minY=Math.min(minY,start.y,end.y);
      maxX=Math.max(maxX,start.x,end.x);maxY=Math.max(maxY,start.y,end.y);
    }
    if (resized) {
      const old=this.pathTexture;
      this.pathTexture=PIXI.Texture.fromBuffer(this.pathData,count,2,{
        type:PIXI.TYPES.FLOAT, format:PIXI.FORMATS.RGBA,
        alphaMode:PIXI.ALPHA_MODES.NPM, scaleMode:PIXI.SCALE_MODES.NEAREST,
        mipmap:PIXI.MIPMAP_MODES.OFF
      });
      this.mesh.shader.uniforms.uPath=this.pathTexture;
      old?.destroy(true);
    } else this.pathTexture.baseTexture.update();
    const half=this.mesh.shader.uniforms.uBeamWidth*0.5;
    this.mesh.geometry.getBuffer("aVertexPosition").update(new Float32Array([
      minX-half,minY-half,maxX+half,minY-half,
      maxX+half,maxY+half,minX-half,maxY+half
    ]));
    this.mesh.shader.uniforms.uSegmentCount=count;
    const elevation=Number(this.config.elevation);
    const changed=this.root.beamElevation!==elevation;
    this.root.beamElevation=elevation;
    if (changed) canvas.primary.sortChildren();
    this.update();
  }

  async refresh(context) {
    if (this.destroyed) return this;
    if (this.root && JSON.stringify(context.config)===this.appearanceKey) {
      this.updatePath(context);
      return this;
    }
    return super.refresh(context);
  }

  update() {
    if (!this.destroyed && this.mesh) this.mesh.shader.uniforms.uTime=(performance.now()-this.startTime)/1000;
  }

  destroy() {
    if (this.destroyed) return;
    if (this.ticker) canvas.app.ticker.remove(this.ticker);
    this.ticker=null;
    // root owns the mesh once attached; also cover a failure before root allocation.
    if (!this.root) this.mesh?.destroy({ children:true,texture:false,baseTexture:false });
    super.destroy();
    this.mesh=null;
    this.pathTexture?.destroy(true);
    this.pathTexture=null;
    this.pathData=null;
  }

  status() {
    return { ...super.status(), type:this.config.shaderName, segmentCount:this.path?.segments?.length ?? 0,
      meshCount:this.mesh ? 1 : 0 };
  }
}

function clampNumber(value,min,max,fallback) {
  const number=Number(value);
  return Number.isFinite(number) ? Math.min(max,Math.max(min,number)) : fallback;
}
function colorToVec3(value) {
  const color=typeof value === "string" ? parseInt(value.replace("#",""),16) : Number(value);
  return [(color>>16&255)/255,(color>>8&255)/255,(color&255)/255];
}
