/** Shared source-token filter for Token and Wall reaction targets. */
import { BeamStore } from "./BeamStore.js";

export function normalizeReceiverFilter(config = {}) {
  const filterEmitters = config.filterEmitters ?? false;
  const emitterTokenUuids = config.emitterTokenUuids ?? [];
  if (typeof filterEmitters !== "boolean" || !Array.isArray(emitterTokenUuids)
    || emitterTokenUuids.some(uuid => typeof uuid !== "string" || !/^Scene\.[^.]+\.Token\.[^.]+$/.test(uuid))) {
    throw new Error("Invalid receiver emitter filter.");
  }
  return { filterEmitters, emitterTokenUuids: [...new Set(emitterTokenUuids)] };
}

export function receiverAcceptsEmitter(config, uuid) {
  return !config?.filterEmitters || (Array.isArray(config.emitterTokenUuids) && config.emitterTokenUuids.includes(uuid));
}

/** Retain unavailable selections so deleting an emitter never broadens a restricted filter. */
export function prepareReceiverFilter(scene, config) {
  const filter = normalizeReceiverFilter(config);
  const uuids = new Set(BeamStore.getAll(scene).map(beam => beam.originTokenUuid));
  for (const uuid of filter.emitterTokenUuids) uuids.add(uuid);
  const tokens = new Map([...scene.tokens].map(token => [token.uuid, token]));
  const names = new Map();
  for (const uuid of uuids) {
    const name = tokens.get(uuid)?.name;
    if (name) names.set(name, (names.get(name) ?? 0) + 1);
  }
  return { ...filter, emitters: [...uuids].map(uuid => ({
    uuid, label: tokens.has(uuid) ? (names.get(tokens.get(uuid).name) > 1
      ? `${tokens.get(uuid).name} (${tokens.get(uuid).id})` : tokens.get(uuid).name) : `Unavailable emitter: ${uuid}`,
    selected: filter.emitterTokenUuids.includes(uuid)
  })).sort((a, b) => a.label.localeCompare(b.label)) };
}

export function readReceiverFilter(form) {
  return normalizeReceiverFilter({
    filterEmitters: Boolean(form.querySelector('[name="filterEmitters"]')?.checked),
    emitterTokenUuids: Array.from(form.querySelectorAll('[name="emitterTokenUuid"]:checked'), input => input.value)
  });
}
