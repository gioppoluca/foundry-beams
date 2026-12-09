/** Local audio ownership for one beam. Foundry owns listeners, playback, channel volume and audio unlocking. */
import { buildSegmentRectangle } from "../geometry/BeamPathCalculator.js";
import { resolveBeamAudio } from "./BeamAudioSettings.js";
import { createBeamSoundSource } from "./BeamSoundSource.js";
import { logger } from "../utils/logger.js";

export class BeamAudioEffect {
  /** Store ownership only. Sources and Sound instances are allocated when configured audio is refreshed. */
  constructor(id) {
    this.id = id;
    this.sources = new Map();
    this.key = "";
    this.context = null;
    this.destroyed = false;
    this.failed = false;
    this.failureKey = "";
  }

  /** Whether this effect currently owns native voices that need prepared-pose updates. */
  get active() { return !this.destroyed && this.sources.size > 0; }

  /** Reuse segment voices for path/config changes; never write AmbientSound, Wall, Region or Token Documents. */
  refresh({ beam, tokenSource, path }, { force = false } = {}) {
    if (this.destroyed) return;
    this.context = { beam, tokenSource, path };
    const configKey = JSON.stringify([beam.audio, beam.beamWidth, tokenSource.levelId,
      tokenSource.elevation + Number(beam.elevationOffset ?? 0)]);
    const key = JSON.stringify([configKey, path.points]);
    if (this.failed && !force && configKey === this.failureKey) return;
    if (!force && key === this.key) return;
    this.key = key;
    try {
      const config = resolveBeamAudio(beam.audio);
      if (!config.enabled || !path.segments.length || config.volume === 0) {
        this.#clear(); this.failed = false; return;
      }
      if (!canvas.sounds?.sources || !CONFIG.Canvas.polygonBackends.sound?.create) {
        throw new Error("The native canvas sound layer is unavailable.");
      }
      if (!canvas.scene.levels.get(tokenSource.levelId)) throw new Error("The beam's source Level is unavailable.");
      const wanted = new Set();
      for (const segment of path.segments) {
        if (!(segment.length > 0)) continue;
        const index = segment.index, sourceId = "foundry-beams.audio." + this.id + "." + index;
        wanted.add(index);
        let source = this.sources.get(index);
        // Core may rebuild its source collection. A missing owned source is
        // replaced, rather than reviving an instance that core may have destroyed.
        if (source && canvas.sounds.sources.get(sourceId) !== source) {
          source.destroy(); this.sources.delete(index); source = null;
        }
        if (!source) {
          source = createBeamSoundSource(sourceId);
          this.sources.set(index, source);
        }
        const width = Number(beam.beamWidth ?? 8) * config.widthMultiplier;
        const rectangle = buildSegmentRectangle(segment.start, segment.end, segment.normal, width);
        source.initialize({
          x: (segment.start.x + segment.end.x) / 2, y: (segment.start.y + segment.end.y) / 2,
          elevation: tokenSource.elevation + Number(beam.elevationOffset ?? 0), level: tokenSource.levelId,
          path: config.path, volume: config.volume, disabled: false, easing: false, repeat: true,
          // Radius remains useful native metadata, but does not define the boundary.
          radius: Math.hypot(segment.length / 2, width / 2),
          beamPolygon: rectangle.flatMap(point => [point.x, point.y])
        });
        if (canvas.sounds.sources.get(sourceId) !== source) source.add();
      }
      for (const [index, source] of this.sources) {
        if (wanted.has(index)) continue;
        source.destroy(); this.sources.delete(index);
      }
      this.failed = false;
      this.failureKey = "";
      this.#requestSync();
    } catch (error) {
      // A bad/missing audio capability must not suppress the beam or retry on
      // every animation frame. A changed config or explicit refresh can retry.
      const report = !this.failed;
      this.#clear(); this.failed = true; this.failureKey = configKey;
      if (report) {
        logger.error("Beam audio could not be initialized", { beamId: this.id, error: error.message });
        if (game.user.isGM) ui.notifications?.warn("Beam audio: " + error.message);
      }
    }
  }

  /** Rejoin a native sound-source initialization pass without involving the command or drawing layers. */
  restore() {
    if (this.context && !this.destroyed) this.refresh(this.context, { force: true });
  }

  /** Coalesce audibility changes through Foundry's perception scheduler, using native listeners on every client. */
  #requestSync() {
    if (canvas.ready) canvas.perception?.update({ refreshSounds: true });
  }

  /** Stop all owned sources synchronously at the effect boundary; native Sound cleanup stays with Foundry. */
  #clear() {
    const hadSources = this.sources.size > 0;
    for (const source of this.sources.values()) {
      try { source.destroy(); }
      catch (error) { logger.error("Beam audio cleanup failed", { beamId: this.id, error: error.message }); }
    }
    this.sources.clear();
    if (hadSources) this.#requestSync();
  }

  /** Release local resources on power-off, deletion or canvas teardown without changing world data. */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.#clear();
    this.context = null;
  }

  /** Report native source geometry for troubleshooting; no live Sound or source objects escape. */
  status() {
    return { backend: "native", sourceCount: this.sources.size, failed: this.failed,
      sources: [...this.sources.values()].map(source => ({ sourceId: source.sourceId,
        x: source.data.x, y: source.data.y, elevation: source.data.elevation, level: source.data.level,
        volume: source.data.volume, boundary: [...source.data.beamPolygon], polygon: [...(source.shape?.points ?? [])] })) };
  }
}
