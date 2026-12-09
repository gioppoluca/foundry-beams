/**
 * Texture resolution helpers: generated shapes, external images and sprite-sheet frames.
 */
import { compileSpriteAnimation } from "./ParticleSpriteAnimation.js";
const textureCache = new Map();
const sheetFrameCache = new WeakMap();
const atlasCache = new Map();
const spriteSetCache = new Map();
const generatedKinds = new Set(["circle", "spark", "shard", "soft", "bubble"]);

/**
 * Resolves a configured shape or image into a PIXI texture. Missing assets fail explicitly.
 */
export async function resolveTexture(texture, size = 8) {
  if (texture instanceof PIXI.Texture) return texture;

  if (typeof texture === "string" && !generatedKinds.has(texture)) {
    const loaded = await foundry.canvas.loadTexture(texture);
    if (!(loaded instanceof PIXI.Texture)) throw new Error("Beam texture unavailable: " + texture);
    return loaded;
  }

  const kind = texture ?? "circle";
  const key = `${kind}:${size}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const generated = createGeneratedTexture(kind, size);
  textureCache.set(key, generated);
  return generated;
}

/**
 * Creates a simple generated PIXI texture used when no external asset is supplied.
 */
function createGeneratedTexture(kind, size) {
  const g = new PIXI.Graphics();

  switch (kind) {
    case "spark":
      g.beginFill(0xffffff, 1);
      g.drawPolygon([-size * 0.25, 0, 0, -size * 1.4, size * 0.25, 0, 0, size * 1.4]);
      g.endFill();
      break;

    case "shard":
      g.beginFill(0xffffff, 1);
      g.drawPolygon([0, -size * 1.5, size * 0.55, -size * 0.2, size * 0.2, size * 1.3, -size * 0.55, size * 0.15]);
      g.endFill();
      break;

    case "soft":
      g.beginFill(0xffffff, 0.12);
      g.drawCircle(0, 0, size * 1.8);
      g.endFill();
      g.beginFill(0xffffff, 0.24);
      g.drawCircle(0, 0, size * 1.1);
      g.endFill();
      g.beginFill(0xffffff, 0.38);
      g.drawCircle(0, 0, size * 0.55);
      g.endFill();
      break;

    case "bubble":
      g.beginFill(0xffffff, 0.85);
      g.drawCircle(0, 0, size);
      g.endFill();
      g.beginFill(0xffffff, 0.35);
      g.drawCircle(-size * 0.35, -size * 0.35, size * 0.35);
      g.endFill();
      break;

    case "circle":
    default:
      g.beginFill(0xffffff, 1);
      g.drawCircle(0, 0, size);
      g.endFill();
  }

  const texture = canvas.app.renderer.generateTexture(g);
  g.destroy(true);
  return texture;
}

/**
 * Maps a friendly blend-mode name to the PIXI blend-mode constant.
 */
export function blendMode(name = "NORMAL") {
  return PIXI.BLEND_MODES[String(name).toUpperCase()] ?? PIXI.BLEND_MODES.NORMAL;
}


/**
 * Loads a sprite sheet image and slices it into frame textures for animated particles.
 */
export async function resolveSpriteSheetFrames(texturePath, sheetConfig) {
  return (await resolveParticleSpriteSheet(texturePath, sheetConfig)).textures;
}

/** Resolve named sequence banks and playback metadata without assuming a grid or a fixed pose count. */
export async function resolveParticleSpriteSheet(texturePath, sheetConfig) {
  const key = JSON.stringify([texturePath, sheetConfig]);
  if (!spriteSetCache.has(key)) {
    const pending = prepareParticleSpriteSheet(texturePath, sheetConfig);
    spriteSetCache.set(key, pending);
    pending.catch(() => { if (spriteSetCache.get(key) === pending) spriteSetCache.delete(key); });
  }
  return spriteSetCache.get(key);
}

/** Prepare one shared sequence binding; per-beam motion only samples these immutable-by-contract indices. */
async function prepareParticleSpriteSheet(texturePath, sheetConfig) {
  if (!sheetConfig.atlas) {
    const textures = await resolveGridFrames(texturePath, sheetConfig);
    const sequence = { name: "grid", frames: textures.map((_texture, index) => index) };
    return { textures, animation: compileSpriteAnimation(sheetConfig.playback, [sequence]) };
  }
  if (sheetConfig.animation && sheetConfig.sequences) throw new Error("Specify one atlas animation or a list of sequences.");
  const references = sheetConfig.sequences ?? (sheetConfig.animation ? [sheetConfig.animation] : []);
  if (!Array.isArray(references) || !references.length) throw new Error("Particle atlas sequences are missing.");
  const sheet = await resolveAtlas(texturePath, sheetConfig.atlas), textures = [], sequences = [];
  for (const reference of references) {
    const descriptor = typeof reference === "string" ? { name: reference } : reference;
    const frames = sheet.animations[descriptor?.name];
    if (!frames?.length) throw new Error("Unknown beam atlas animation: " + descriptor?.name);
    const start = textures.length;
    textures.push(...frames);
    sequences.push({ name: descriptor.name, side: descriptor.side, frames: frames.map((_frame, index) => start + index) });
  }
  return { textures, animation: compileSpriteAnimation(sheetConfig.playback, sequences) };
}

/** Slice a user-supplied regular sheet, retaining the same shared-base frame cache as named atlases. */
async function resolveGridFrames(texturePath, sheetConfig) {
  const baseTexture = await resolveTexture(texturePath);

  const columns = Number(sheetConfig.columns ?? 1);
  const rows = Number(sheetConfig.rows ?? 1);
  const frameWidth = Number(sheetConfig.frameWidth ?? (baseTexture.width / columns));
  const frameHeight = Number(sheetConfig.frameHeight ?? (baseTexture.height / rows));
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1
    || !Number.isFinite(frameWidth) || !Number.isFinite(frameHeight)
    || frameWidth <= 0 || frameHeight <= 0
    || frameWidth * columns > baseTexture.width || frameHeight * rows > baseTexture.height) {
    throw new Error("Invalid beam sprite-sheet grid.");
  }
  const key = JSON.stringify([columns, rows, frameWidth, frameHeight]);
  if (!sheetFrameCache.has(baseTexture)) sheetFrameCache.set(baseTexture, new Map());
  const cached = sheetFrameCache.get(baseTexture);
  if (cached.has(key)) return cached.get(key);

  const frames = [];

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const frame = new PIXI.Texture(
        baseTexture.baseTexture,
        new PIXI.Rectangle(
          x * frameWidth,
          y * frameHeight,
          frameWidth,
          frameHeight
        )
      );
      // A regular grid has no authored pivot. Preserve its centered placement,
      // while named atlases retain the anchors parsed from their metadata.
      if (frame.defaultAnchor) frame.defaultAnchor.set(0.5, 0.5);
      else frame.defaultAnchor = { x: 0.5, y: 0.5 };
      frames.push(frame);
    }
  }

  cached.set(key, frames);
  return frames;
}

/** Load a standard PIXI atlas once; sequence selection never duplicates its GPU base texture. */
async function resolveAtlas(texturePath, atlasPath) {
  const key = JSON.stringify([texturePath, atlasPath]);
  if (!atlasCache.has(key)) {
    const pending = (async () => {
      const response = await fetch(atlasPath);
      if (!response.ok) throw new Error("Beam sprite atlas unavailable: " + atlasPath);
      const data = await response.json();
      const texture = await resolveTexture(texturePath);
      const sheet = new PIXI.Spritesheet(texture.baseTexture, data);
      await sheet.parse();
      return sheet;
    })();
    atlasCache.set(key, pending);
    // A failed load must be retryable after the asset or network is repaired.
    pending.catch(() => { if (atlasCache.get(key) === pending) atlasCache.delete(key); });
  }
  return atlasCache.get(key);
}
