/** Native sound-source adapter. Only owned sources use this subclass; core prototypes are never patched. */
const sourceClasses = new WeakMap();

/** Construct lazily so worlds without configured audio never need the optional native sound API. */
export function createBeamSoundSource(sourceId) {
  const Base = foundry.canvas.sources?.PointSoundSource;
  if (typeof Base !== "function" || typeof Base.prototype.sync !== "function") {
    throw new Error("Beam audio requires a V14 build with PointSoundSource.sync support.");
  }
  if (!sourceClasses.has(Base)) {
    class BeamSoundSource extends Base {
      static defaultData = { ...Base.defaultData, beamPolygon: [], radius: 0, repeat: true };

      /** Rebuild on native source initialization, including wall and Level topology changes. */
      _couldShapesChange() { return true; }

      /** Keep native wall/surface options and replace its circular boundary with this segment's rectangle. */
      _getPolygonConfiguration() {
        const config = super._getPolygonConfiguration();
        return { ...config, type: "sound", source: this, level: this.level,
          // A circle, including an approximated one, must not trim a long rectangle's corners.
          radius: undefined, hasLimitedRadius: false, boundaryShapes: [new PIXI.Polygon(this.data.beamPolygon)] };
      }

      /** Let the native sound backend intersect the rectangle with sound-blocking walls in its source Level. */
      _createShapes() {
        this.shape = CONFIG.Canvas.polygonBackends.sound.create(
          { x: this.data.x, y: this.data.y, elevation: this.data.elevation }, this._getPolygonConfiguration()
        );
      }
    }
    sourceClasses.set(Base, BeamSoundSource);
  }
  return new (sourceClasses.get(Base))({ sourceId });
}
