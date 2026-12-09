/**
 * Procedural laser shader.
 *
 * Central mostly-straight laser core with subtle FBM jitter, soft glow,
 * and shader-generated pseudo-particles inside the glow field.
 */
const shaderDefinition = {
    name: "shader-laser",

    defaultConfig: {
        color: 0xff2222,
        alpha: 0.98,

        coreWidth: 0.035,
        innerGlowWidth: 0.16,
        outerGlowWidth: 0.48,

        jitterFrequency: 0.004,
        jitterAmplitude: 0.018,
        jitterSpeed: 1.1,

        pulseSpeed: 18.0,

        particleIntensity: 1.25,
        particleDensity: 26.0,
        particleSpeed: 1.4,
        particleSize: 0.14,

        // Point accents use beamWidth as their size reference. The existing
        // body parameters above retain their original values and meaning.
        source: {
            enabled: true, radiusFactor: 1.4, intensity: 0.75,
            whiteCore: 0.85, pulseAmount: 0.06, pulseHz: 1.2,
            sparks: { enabled: false, count: 0, speed: 40, lifetimeMs: 300, sizeFactor: 0.10, spreadDegrees: 100 }
        },
        reflection: {
            enabled: true, radiusFactor: 1.2, intensity: 0.60,
            whiteCore: 0.80, pulseAmount: 0.04, pulseHz: 1.8,
            sparks: { enabled: false, count: 0, speed: 40, lifetimeMs: 300, sizeFactor: 0.10, spreadDegrees: 100 }
        },
        impact: {
            enabled: true, radiusFactor: 2.2, intensity: 0.90,
            whiteCore: 0.90, pulseAmount: 0.10, pulseHz: 2.4,
            sparks: { enabled: true, count: 6, speed: 60, lifetimeMs: 300, sizeFactor: 0.12, spreadDegrees: 140 }
        }
    },

    defaultBaseLine: {
        enabled: false,
        color: 0xff2222,
        alpha: 0.95,
        width: 42
    },

    vertexShader: `
attribute vec2 aVertexPosition;
attribute vec2 aUv;

uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;

varying vec2 vUv;

void main(void) {
  vUv = aUv;
  vec3 position = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,

    fragmentShader: `
precision mediump float;

varying vec2 vUv;

uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;

uniform float uCoreWidth;
uniform float uInnerGlowWidth;
uniform float uOuterGlowWidth;

uniform float uJitterFrequency;
uniform float uJitterAmplitude;
uniform float uJitterSpeed;

uniform float uPulseSpeed;

uniform float uParticleIntensity;
uniform float uParticleDensity;
uniform float uParticleSpeed;
uniform float uParticleSize;

uniform float uSegmentStartDistance;
uniform float uSegmentLength;
uniform float uTotalPathLength;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash12(i + vec2(0.0, 0.0));
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  float total = 0.0;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= 2.03;
  amplitude *= 0.52;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= 2.03;
  amplitude *= 0.52;

  value += amplitude * valueNoise(p);
  total += amplitude;
  p *= 2.03;
  amplitude *= 0.52;

  value += amplitude * valueNoise(p);
  total += amplitude;

  return value / total;
}

float pathX() {
  return clamp(
    (uSegmentStartDistance + vUv.x * uSegmentLength) / max(1.0, uTotalPathLength),
    0.0,
    1.0
  );
}

float pathDistance() {
  return uSegmentStartDistance + vUv.x * uSegmentLength;
}

float laserCenter(float worldX) {
  float t = uTime * uJitterSpeed;

  float slow = fbm(vec2(worldX * uJitterFrequency, t * 0.35));
  float fast = fbm(vec2(worldX * uJitterFrequency * 4.0 + 13.7, t * 0.9));

  float displacement =
    (slow - 0.5) * 0.75 +
    (fast - 0.5) * 0.25;

  return 0.5 + displacement * uJitterAmplitude;
}

float particleField(float worldX, float y, float center, float distFromCenter) {
  float glowMask = 1.0 - smoothstep(uInnerGlowWidth, uOuterGlowWidth, distFromCenter);

  vec2 gridUv = vec2(
    worldX / max(1.0, uParticleDensity) - uTime * uParticleSpeed,
    y * 3.5
  );

  vec2 cell = floor(gridUv);
  vec2 local = fract(gridUv);

  float rnd = hash12(cell);
  float active = step(0.48, rnd);

  vec2 particleCenter = vec2(
    hash12(cell + vec2(11.1, 3.7)),
    hash12(cell + vec2(5.3, 19.9))
  );

  float d = length(local - particleCenter);
  float particle = 1.0 - smoothstep(0.0, uParticleSize, d);

  float centerBias = 1.0 - smoothstep(0.0, uOuterGlowWidth, abs(y - center));
  float flicker = 0.55 + 0.45 * hash12(vec2(cell.x, floor(uTime * 16.0) + cell.y));

  return particle * active * centerBias * glowMask * flicker;
}

void main(void) {
  float x = pathX();
  float worldX = pathDistance();
  float y = vUv.y;

  float center = laserCenter(worldX);
  float dist = abs(y - center);

  float pulseTick = floor(uTime * uPulseSpeed);
  float pulse = 0.86 + 0.14 * hash12(vec2(pulseTick, 4.0));

  float core = 1.0 - smoothstep(0.0, uCoreWidth, dist);
  float innerGlow = 1.0 - smoothstep(uCoreWidth, uInnerGlowWidth, dist);
  float outerGlow = 1.0 - smoothstep(uInnerGlowWidth, uOuterGlowWidth, dist);

  float particles = particleField(worldX, y, center, dist) * uParticleIntensity;

  float pathEndFade =
    smoothstep(0.0, 0.012, x) *
    (1.0 - smoothstep(0.988, 1.0, x));

  float whiteCore = core * 2.2 * pulse;
  float coloredGlow = innerGlow * 0.55 + outerGlow * 0.22 + particles;

  float alpha = clamp(
    (whiteCore * 0.82 + coloredGlow * 0.42) * pathEndFade * uAlpha,
    0.0,
    1.0
  );

  if (alpha < 0.01) discard;

  vec3 color = vec3(1.0) * whiteCore + uColor * coloredGlow;
  color = color / max(whiteCore + coloredGlow, 1.0);

  gl_FragColor = vec4(color * alpha, alpha);
}
`,

    /**
     * Translate resolved material values into bounded GLSL uniforms for this concrete shader.
     * Path-length uniforms are filled by ShaderBeamEffect after segment geometry is known.
     */
    buildUniforms(config, helpers) {
        const { colorToVec3, clampNumber } = helpers;

        return {
            uTime: 0,
            uColor: new Float32Array(colorToVec3(config.color ?? this.defaultConfig.color)),
            uAlpha: clampNumber(config.alpha, 0.05, 1.0, this.defaultConfig.alpha),

            uCoreWidth: clampNumber(config.coreWidth, 0.004, 0.08, this.defaultConfig.coreWidth),
            uInnerGlowWidth: clampNumber(config.innerGlowWidth, 0.02, 0.25, this.defaultConfig.innerGlowWidth),
            uOuterGlowWidth: clampNumber(config.outerGlowWidth, 0.08, 0.75, this.defaultConfig.outerGlowWidth),

            uJitterFrequency: clampNumber(config.jitterFrequency, 0.001, 0.05, this.defaultConfig.jitterFrequency),
            uJitterAmplitude: clampNumber(config.jitterAmplitude, 0.0, 0.18, this.defaultConfig.jitterAmplitude),
            uJitterSpeed: clampNumber(config.jitterSpeed, 0.0, 8.0, this.defaultConfig.jitterSpeed),

            uPulseSpeed: clampNumber(config.pulseSpeed, 0.0, 40.0, this.defaultConfig.pulseSpeed),

            uParticleIntensity: clampNumber(config.particleIntensity, 0.0, 1.5, this.defaultConfig.particleIntensity),
            uParticleDensity: clampNumber(config.particleDensity, 8.0, 140.0, this.defaultConfig.particleDensity),
            uParticleSpeed: clampNumber(config.particleSpeed, -8.0, 8.0, this.defaultConfig.particleSpeed),
            uParticleSize: clampNumber(config.particleSize, 0.015, 0.22, this.defaultConfig.particleSize),

            uSegmentStartDistance: 0,
            uSegmentLength: 1,
            uTotalPathLength: 1
        };
    }
};

/**
 * Local glow and analytic sparks. Each accent is one small mesh, not a particle
 * emitter. The body keeps its original program; point meshes share this one.
 * Local +Y faces away from the wall, so the same shader works at any wall angle.
 */
shaderDefinition.pointShader = {
    vertexShader: shaderDefinition.vertexShader,
    fragmentShader: `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uExtent;
uniform float uRadius;
uniform float uIntensity;
uniform float uWhiteCore;
uniform float uPulseAmount;
uniform float uPulseHz;
uniform float uSeed;
uniform float uClipSurface;
uniform float uSparkCount;
uniform float uSparkSpeed;
uniform float uSparkLifetime;
uniform float uSparkSize;
uniform float uSparkSpread;

// Stable variation for an indexed analytic spark; no CPU particle state.
float pointHash(float value) {
    return fract(sin(value * 12.9898 + 4.1414) * 43758.5453);
}

// Distance to a finite streak rather than an infinitely extended line.
float distanceToTrail(vec2 p, vec2 start, vec2 end) {
    vec2 delta = end - start;
    float t = clamp(dot(p - start, delta) / max(dot(delta, delta), 0.0001), 0.0, 1.0);
    return length(p - start - delta * t);
}

// Reconstruct short spark trajectories from the shared time and contact seed.
float sparkField(vec2 p) {
    float result = 0.0;
    // A fixed upper bound keeps compilation and pixel cost predictable.
    for (int i = 0; i < 8; i++) {
        if (float(i) >= uSparkCount) break;
        float key = float(i) * 7.13 + uSeed;
        float clock = uTime / uSparkLifetime + pointHash(key);
        float cycle = floor(clock);
        float age = fract(clock);
        float angle = (pointHash(key + cycle * 1.71) - 0.5) * uSparkSpread;
        vec2 direction = vec2(sin(angle), cos(angle));
        float speed = uSparkSpeed * (0.6 + pointHash(key + 2.7) * 0.4);
        vec2 head = direction * speed * age * uSparkLifetime;
        float trail = min(uSparkSize * 4.0, speed * 0.035);
        float distance = distanceToTrail(p, head - direction * trail, head);
        float size = max(0.25, uSparkSize * (1.0 - age * 0.65));
        float envelope = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.45, 1.0, age));
        result += exp(-4.0 * distance * distance / (size * size)) * envelope;
    }
    return result;
}

void main(void) {
    vec2 p = (vUv - 0.5) * (2.0 * uExtent);
    // Wall-side clipping also applies to sparks: accents cannot shine through
    // the surface they hit. Foundry still handles Tile/Surface coverage.
    if (uClipSurface > 0.5 && p.y < 0.0) discard;
    float r = length(p) / uRadius;
    float edge = 1.0 - smoothstep(0.75, 1.0, r);
    float glow = exp(-4.5 * r * r) * edge;
    float core = exp(-38.0 * r * r) * edge;
    float sparks = sparkField(p);
    float pulse = 1.0 + uPulseAmount * sin(uTime * uPulseHz * 6.2831853 + uSeed);
    float alpha = clamp((glow * 0.55 + core * 0.85 + sparks * 0.8)
        * pulse * uIntensity * uAlpha, 0.0, 1.0);
    if (alpha < 0.002) discard;
    float white = clamp((core + sparks * 0.55) * uWhiteCore, 0.0, 1.0);
    vec3 color = mix(uColor, vec3(1.0), white);
    gl_FragColor = vec4(color * alpha, alpha);
}
`,
    /** Convert one normalized point descriptor to uniforms; all meshes share the effect clock. */
    buildUniforms(config, helpers, point) {
        const settings = point.settings;
        return {
            uTime: 0, uColor: new Float32Array(helpers.colorToVec3(config.color)),
            uAlpha: helpers.clampNumber(config.alpha, 0, 1, 0.98),
            uExtent: point.extent, uRadius: point.radius,
            uIntensity: settings.intensity, uWhiteCore: settings.whiteCore,
            uPulseAmount: settings.pulseAmount, uPulseHz: settings.pulseHz,
            uSeed: point.seed, uClipSurface: point.clipSurface ? 1 : 0,
            uSparkCount: settings.sparks.enabled ? settings.sparks.count : 0,
            uSparkSpeed: settings.sparks.speed,
            uSparkLifetime: settings.sparks.lifetimeMs / 1000,
            uSparkSize: settings.sparks.size, uSparkSpread: settings.sparks.spreadDegrees * Math.PI / 180
        };
    }
};

import { ShaderBeamStyle } from "../../rendering/shader/ShaderBeamStyle.js";

export class LaserShaderStyle extends ShaderBeamStyle {
  static id = shaderDefinition.name;
  static label = "Laser Shader";
  static shaderDefinition = shaderDefinition;
  static supportsPathUpdates = true;
  static editorLabel = "foundry-beams.LaserShader.Details";
  static editorToggles = [
    { path: "shader.source.enabled", label: "foundry-beams.LaserShader.Source" },
    { path: "shader.reflection.enabled", label: "foundry-beams.LaserShader.Reflection" },
    { path: "shader.impact.enabled", label: "foundry-beams.LaserShader.Impact" },
    { path: "shader.impact.sparks.enabled", label: "foundry-beams.LaserShader.Sparks" }
  ];

  /** Describe source and actual wall contacts using the canonical path; never trace another ray. */
  static getPointEffects({ path, config }) {
    const segments = path?.segments ?? [];
    if (!segments.length) return [];
    const points = [], first = segments[0];
    const source = makePoint("source", "source", first.start,
      { x: first.dx / first.length, y: first.dy / first.length }, false, config);
    if (source) points.push(source);
    for (const [index, segment] of segments.entries()) {
      const hit = segment.collision;
      if (!hit?.wallId || hit.edgeType === "outerBounds") continue;
      const role = hit.reflected ? "reflection" : index === segments.length - 1 ? "impact" : null;
      if (!role) continue;
      const normal = hit.surfaceNormal ?? { x: -segment.dx / segment.length, y: -segment.dy / segment.length };
      const point = makePoint(role, `${role}:${hit.wallId}:${hit.bounceIndex}`, segment.end, normal, true, config);
      if (point) points.push(point);
    }
    return points;
  }
}

/** Resolve bounded material values and a conservative drawing area for one accent. */
function makePoint(role, key, center, normal, clipSurface, config) {
    const defaults = shaderDefinition.defaultConfig[role];
    const raw = config[role] ?? defaults;
    if (raw.enabled === false) return null;
    const width = bounded(config.width, 0.1, 10000, 8);
    const radius = bounded(width * bounded(raw.radiusFactor, 0.1, 8, defaults.radiusFactor), 1, 256, 8);
    const spark = raw.sparks ?? defaults.sparks;
    const sparks = {
        enabled: spark.enabled !== false,
        count: Math.floor(bounded(spark.count, 0, 8, defaults.sparks.count)),
        speed: bounded(spark.speed, 0, 300, defaults.sparks.speed),
        lifetimeMs: bounded(spark.lifetimeMs, 50, 1000, defaults.sparks.lifetimeMs),
        size: bounded(width * bounded(spark.sizeFactor, 0.02, 0.5, defaults.sparks.sizeFactor), 0.25, 8, 1),
        spreadDegrees: bounded(spark.spreadDegrees, 0, 180, defaults.sparks.spreadDegrees)
    };
    const settings = {
        intensity: bounded(raw.intensity, 0, 3, defaults.intensity),
        whiteCore: bounded(raw.whiteCore, 0, 1, defaults.whiteCore),
        pulseAmount: bounded(raw.pulseAmount, 0, 0.5, defaults.pulseAmount),
        pulseHz: bounded(raw.pulseHz, 0, 12, defaults.pulseHz), sparks
    };
    // Include the whole analytic trajectory and its trail in the drawing quad.
    const travel = sparks.enabled && sparks.count ? sparks.speed * sparks.lifetimeMs / 1000 + sparks.size * 4 : 0;
    return { key, role, center, normal, clipSurface, radius, settings,
        extent: Math.max(radius * 1.05, travel), seed: pointSeed(`${config.id}:${key}`) };
}

/** Clamp untrusted numeric material overrides without allowing NaN into GPU uniforms. */
function bounded(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

/** Give each contact a stable phase while it moves; no random state is stored on Documents. */
function pointSeed(key) {
    let hash = 0;
    for (const character of key) hash = ((hash * 31) + character.charCodeAt(0)) >>> 0;
    return (hash % 4096) / 4096 * 6.2831853;
}
