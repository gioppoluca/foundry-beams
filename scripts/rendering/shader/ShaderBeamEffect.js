/**
 * Procedural segment meshes with optional point accents supplied by a material.
 * Materials opt into prepared-pose updates. Other shader families retain their
 * existing rebuild lifecycle. Neither path creates a particle emitter.
 */
import { MODULE_ID } from "../../utils/constants.js";
import { BeamCanvas } from "../BeamCanvas.js";
import { logger } from "../../utils/logger.js";
import { BaseBeamEffect } from "../BaseBeamEffect.js";

/**
 * Own segment/point GPU resources, their common clock and primary-layer root.
 */
export class ShaderBeamEffect extends BaseBeamEffect {
  /**
   * Store context only. create() allocates meshes and registers the ticker.
   */
  constructor(context = {}) {
    super(context);
    this.meshes = [];
    this.ticker = null;
    this.startTime = 0;
    this.records = new Map();
    this.appearanceKey = "";
    // Runtime capability detection is intentional: only opted-in materials
    // receive prepared-pose updates; existing shader styles keep their contract.
    if (this.styleClass?.supportsPathUpdates) this.updatePath = this.#updatePath.bind(this);
  }

  /**
   * Validate the canonical segments, build primary meshes and start uniform animation.
   * A partial allocation failure destroys resources before propagating the error.
   */
  async create() {
    if (this.destroyed || this.root) return this;
    if (!Array.isArray(this.path?.segments) || !this.path.segments.length) {
      throw new Error("ShaderBeamEffect requires a path with calculated segments.");
    }
    this.shaderDefinition = this.styleClass?.shaderDefinition;
    if (!this.shaderDefinition) throw new Error("ShaderBeamEffect requires a shader style definition.");
    try {
      this.startTime = performance.now();
      this.root = this.#createPrimaryRoot();
      this.root.name = `${MODULE_ID}.${this.id}.shader`;
      this.#syncMeshes();
      this.appearanceKey = JSON.stringify(this.config);
      this.ticker = this.update.bind(this);
      canvas.app.ticker.add(this.ticker);
      logger.info("Shader beam created", this.status());
    } catch (error) {
      this.destroy();
      throw error;
    }
    return this;
  }

  /** Reuse meshes for a pose-only refresh; material edits still use the normal rebuild lifecycle. */
  async refresh(context) {
    if (this.destroyed) return this;
    if (this.root && this.updatePath && JSON.stringify(context.config) === this.appearanceKey) {
      this.updatePath(context);
      return this;
    }
    return super.refresh(context);
  }

  /** Update drawing geometry and sorting without resetting the clock or touching Documents. */
  #updatePath(context) {
    if (this.destroyed) return;
    this._setContext(context);
    if (!this.root) return;
    const elevationChanged = this.root.beamElevation !== Number(this.config.elevation);
    this.root.beamElevation = Number(this.config.elevation);
    this.#syncMeshes();
    this.appearanceKey = JSON.stringify(this.config);
    if (elevationChanged) canvas.primary.sortChildren();
  }

  /**
   * Creates the primary-layer root container used by this shader effect.
   */
  #createPrimaryRoot() {
    return BeamCanvas.createRoot({
      id: this.id + ".shader",
      elevation: Number(this.config.elevation)
    });
  }

  /**
   * Reconcile canonical segments and material-supplied point descriptors by stable keys.
   * Updating an existing contact uploads vertices/uniforms, not another mesh or ticker.
   */
  #syncMeshes() {
    const totalPathLength = getTotalPathLength(this.path);
    let segmentStartDistance = 0;
    const wanted = [];
    for (const segment of this.path.segments) {
      const segmentLength = getSegmentLength(segment);
      const rectangle = segment.rectangle;

      if (!Array.isArray(rectangle) || rectangle.length < 4) {
        segmentStartDistance += segmentLength;
        continue;
      }

      const uniforms = buildSegmentUniforms(this.config, this.shaderDefinition, segment, {
        segmentStartDistance,
        segmentLength,
        totalPathLength
      });
      // A material may draw beyond its logical width without changing the ray,
      // Regions or Token hits. Its descriptors still use this effect's meshes,
      // primary root and clock; existing styles retain the canonical rectangle.
      const drawing = this.styleClass.getSegmentDrawing?.({ path: this.path, segment, config: this.config, uniforms }) ?? { rectangle };
      if (!Array.isArray(drawing.rectangle) || drawing.rectangle.length !== 4
        || !drawing.rectangle.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
        throw new Error("Invalid shader segment drawing rectangle.");
      }
      Object.assign(uniforms, drawing.uniforms ?? {});
      wanted.push(this.#upsert(`segment:${segment.index}`, drawing.rectangle, this.shaderDefinition, uniforms, "body"));
      segmentStartDistance += segmentLength;
    }
    const points = this.styleClass.getPointEffects?.({ path: this.path, config: this.config }) ?? [];
    if (points.length && !this.shaderDefinition.pointShader) throw new Error("Shader point effects require a pointShader definition.");
    for (const point of points) {
      const definition = this.shaderDefinition.pointShader;
      const uniforms = definition.buildUniforms(this.config, { colorToVec3, clampNumber }, point);
      wanted.push(this.#upsert(`point:${point.key}`, buildPointRectangle(point), definition, uniforms, point.role));
    }
    const keys = new Set(wanted.map(record => record.key));
    for (const [key, record] of this.records) {
      if (keys.has(key)) continue;
      record.mesh.parent?.removeChild(record.mesh);
      record.mesh.destroy({ children: true, texture: false, baseTexture: false });
      this.records.delete(key);
    }
    this.meshes = wanted.map(record => record.mesh);
    // Bodies draw before accents even when a reflection adds a segment later.
    for (const mesh of this.meshes) this.root.addChild(mesh);
    this.update();
  }

  /** Allocate an owned mesh once, then update its vertices and material uniforms in place. */
  #upsert(key, rectangle, definition, uniforms, role) {
    let record = this.records.get(key);
    if (!record) {
      const program = PIXI.Program.from(definition.vertexShader, definition.fragmentShader);
      const mesh = new PIXI.Mesh(buildGeometryFromRectangle(rectangle), new PIXI.Shader(program, uniforms));
      mesh.name = `${this.root.name}.${key}`;
      mesh.object = this.root.object;
      mesh.sort = 0;
      // Compositing belongs to the material definition. Existing definitions
      // keep additive rendering; a tonal material can request normal alpha.
      mesh.blendMode = definition.blendMode === "normal" ? PIXI.BLEND_MODES.NORMAL : PIXI.BLEND_MODES.ADD;
      record = { key, role, mesh };
      this.records.set(key, record);
      // Attach immediately so create() failure cleanup also owns meshes built
      // before a later point descriptor or uniform builder throws.
      this.root.addChild(mesh);
    } else {
      record.mesh.geometry.getBuffer("aVertexPosition").update(new Float32Array(rectangle.flatMap(point => [point.x, point.y])));
      Object.assign(record.mesh.shader.uniforms, uniforms);
    }
    record.mesh.elevation = Number(this.config.elevation ?? 0);
    record.mesh.zIndex = Number(this.config.elevation ?? 0);
    return record;
  }
  /**
   * Advances shader time uniforms so the procedural beam animates inside each mesh rectangle.
   */
  update() {
    if (this.destroyed) return;

    const seconds = (performance.now() - this.startTime) / 1000;
    for (const mesh of this.meshes) {
      if (mesh.shader?.uniforms) mesh.shader.uniforms.uTime = seconds;
    }
  }

  /**
   * Removes canvas objects and ticker callbacks owned by this effect.
   */
  destroy() {
    if (this.destroyed) return;
    if (this.ticker) canvas.app.ticker.remove(this.ticker);
    this.ticker = null;

    super.destroy();
    this.meshes = [];
    this.records.clear();

    logger.debug("Shader beam destroyed", { id: this.id });
  }

  /**
   * Returns diagnostics for the render manager status output.
   */
  status() {
    return {
      id: this.id,
      destroyed: this.destroyed,
      type: this.config.shaderName,
      segmentCount: this.path.segments.length,
      totalPathLength: getTotalPathLength(this.path),
      meshCount: this.meshes.length,
      bodyMeshCount: [...this.records.values()].filter(record => record.role === "body").length,
      pointEffectCount: [...this.records.values()].filter(record => record.role !== "body").length
    };
  }
}

/**
 * Builds a PIXI geometry directly from a path-calculated segment rectangle.
 */
function buildGeometryFromRectangle(rectangle) {
  return new PIXI.Geometry()
    .addAttribute("aVertexPosition", rectangle.flatMap(point => [Number(point.x), Number(point.y)]), 2)
    .addAttribute("aUv", [
      0, 0,
      1, 0,
      1, 1,
      0, 1
    ], 2)
    .addIndex([0, 1, 2, 0, 2, 3]);
}

/**
 * Builds shader uniforms from persisted beam style configuration.
 */
function buildSegmentUniforms(config, shaderDefinition, segment, pathMetrics = {}) {
  const uniforms = shaderDefinition.buildUniforms(config, { colorToVec3, clampNumber });
  const segmentLength = getSegmentLength(segment);
  const totalPathLength = getPositiveNumber(pathMetrics.totalPathLength, segmentLength);

  if (Number.isFinite(Number(config.segmentLength)) && Number.isFinite(segmentLength)) {
    uniforms.uSegmentCount = Math.max(2, Math.ceil(segmentLength / Number(config.segmentLength)));
  }

  if ("uSegmentStartDistance" in uniforms) {
    uniforms.uSegmentStartDistance = getPositiveNumber(pathMetrics.segmentStartDistance, 0);
  }
  if ("uSegmentLength" in uniforms) {
    uniforms.uSegmentLength = segmentLength;
  }
  if ("uTotalPathLength" in uniforms) {
    uniforms.uTotalPathLength = totalPathLength;
  }
  if ("uPathSegmentCount" in uniforms) {
    const preferredLength = getPositiveNumber(config.segmentLength, 50);
    uniforms.uPathSegmentCount = Math.max(2, Math.ceil(totalPathLength / preferredLength));
  }

  return uniforms;
}

/** Build a small quad whose local +Y follows the point's outward-facing normal. */
function buildPointRectangle(point) {
  const length = Math.hypot(point.normal.x, point.normal.y);
  if (!(length > 0) || !Number.isFinite(length) || !(point.extent > 0)
    || !Number.isFinite(point.extent) || !Number.isFinite(point.center.x)
    || !Number.isFinite(point.center.y)) throw new Error("Invalid shader point geometry.");
  const normal = { x: point.normal.x / length, y: point.normal.y / length };
  const tangent = { x: normal.y, y: -normal.x };
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({
    x: point.center.x + (tangent.x * x + normal.x * y) * point.extent,
    y: point.center.y + (tangent.y * x + normal.y * y) * point.extent
  }));
}

/**
 * Reads the full path length calculated by BeamPathCalculator.
 */
function getTotalPathLength(path) {
  return path.totalLength;
}

/**
 * Returns a finite segment length for shader path-coordinate uniforms.
 */
function getSegmentLength(segment) {
  return getPositiveNumber(segment?.length, 0);
}

/**
 * Converts a positive numeric value, otherwise returns the fallback.
 */
function getPositiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

/**
 * Converts either a numeric PIXI color or a CSS #RRGGBB value to the vec3 format expected by GLSL uniforms.
 */
function colorToVec3(value) {
  const color = typeof value === "string" ? cssHexToNumber(value) : Number(value ?? 0x66ccff);
  return [
    ((color >> 16) & 0xff) / 255,
    ((color >> 8) & 0xff) / 255,
    (color & 0xff) / 255
  ];
}

/**
 * Converts a CSS #RRGGBB value to the numeric color format used by PIXI.
 */
function cssHexToNumber(value) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value.trim())) return 0x66ccff;
  return parseInt(value.trim().slice(1), 16);
}


/**
 * Reads a bounded numeric shader parameter, with a safe default for missing or invalid values.
 */
function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
