/**
 * Frame selection for particle atlases. Presets own playback and named sequence
 * choices; materials supply time, birth choice or lifecycle progress. This
 * module owns no textures, clock, engine objects or material-specific phases.
 */

const modes = new Set(["loop", "ping-pong", "variant", "progress", "poses"]);

/** Compile validated frame banks once, keeping per-frame selection independent of atlas layout. */
export function compileSpriteAnimation(playback = {}, sequences) {
  const mode = playback.mode ?? "loop", fps = Number(playback.fps ?? 12);
  if (!modes.has(mode) || !Number.isFinite(fps) || fps < 0) throw new Error("Invalid particle sprite playback.");
  if (!Array.isArray(sequences) || !sequences.length) throw new Error("Particle sprite sequences are empty.");
  const choices = { all: [], 0: [], 1: [] };
  const banks = sequences.map((sequence, index) => {
    if (!Array.isArray(sequence.frames) || !sequence.frames.length
      || !sequence.frames.every(frame => Number.isInteger(frame) && frame >= 0)) throw new Error("Invalid particle sprite sequence: " + sequence.name);
    if (sequence.side !== undefined && sequence.side !== 0 && sequence.side !== 1) throw new Error("Invalid particle sprite side.");
    choices.all.push(index);
    for (const side of [0, 1]) if (sequence.side === undefined || sequence.side === side) choices[side].push(index);
    return { name: sequence.name, frames: [...sequence.frames] };
  });
  let hold;
  if (mode === "poses") {
    const pattern = playback.hold?.pattern, repeats = Number(playback.hold?.repeats);
    if (!Array.isArray(pattern) || !pattern.length || !pattern.every(value => Number.isFinite(value) && value >= 0 && value <= 1)
      || !Number.isFinite(repeats) || repeats <= 0) throw new Error("Pose playback requires a normalized hold pattern and positive repeats.");
    hold = { pattern: [...pattern], repeats };
  }
  return { mode, fps, banks, choices, hold };
}

/** Select one frame from a sequence of any length, including one-frame banks and non-square atlases. */
export function sampleSpriteFrame(animation, { time = 0, offset = 0, choice = 0, side, progress = 0, holdProgress = null } = {}) {
  const available = animation.choices[side === undefined ? "all" : side];
  if (!available?.length) throw new Error("No particle sprite sequence for side: " + side);
  const selected = unit(choice) * available.length, bank = animation.banks[available[Math.floor(selected)]];
  const count = bank.frames.length;
  let frame;
  if (animation.mode === "variant") frame = Math.floor((selected % 1) * count);
  else if (animation.mode === "progress" || animation.mode === "poses") {
    if (animation.mode === "poses" && holdProgress !== null) {
      const hold = animation.hold;
      const step = Math.floor(unit(holdProgress) * hold.pattern.length * hold.repeats) % hold.pattern.length;
      frame = Math.round(hold.pattern[step] * (count - 1));
    } else frame = Math.min(count - 1, Math.floor(unit(progress) * count));
  } else {
    const period = animation.mode === "ping-pong" && count > 1 ? count * 2 - 2 : count;
    frame = Math.floor(Number(time) * animation.fps + Number(offset));
    frame = ((frame % period) + period) % period;
    if (animation.mode === "ping-pong" && frame >= count) frame = period - frame;
  }
  return bank.frames[frame];
}

/** Apply the cached frame and its own anchor before the material fits the sprite to contact planes. */
export function applySpriteFrame(particle, textures, index) {
  const texture = textures[index];
  if (!texture) throw new Error("Particle sprite frame is unavailable: " + index);
  particle.texture = texture;
  const anchor = texture.defaultAnchor ?? { x: 0.5, y: 0.5 };
  particle.anchor.set(anchor.x, anchor.y);
}

/** Keep normalized choices inside the last frame/bank rather than rounding an endpoint past the array. */
function unit(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(1 - Number.EPSILON, number)) : 0;
}
