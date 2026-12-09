/** View data, form validation and option visibility for the nested Beam Automations tab. */
import { getTurnAutomation } from "../integrations/BeamTurnAutomation.js";

export function prepareBeamAutomation(tokenDocument, beams) {
  const config = getTurnAutomation(tokenDocument);
  // A per-emitter ordinal survives native Token and Scene duplication.
  const targetBeamOrdinal = config.targetBeamOrdinal ?? (beams.length === 1 ? beams[0].ordinal : null);
  return {
    ...config, rotate: config.action === "rotate", targeting: config.action === "target",
    directions: ["clockwise", "counterclockwise", "random"].map(value => ({ value, label: `foundry-beams.Automation.${value}`, selected: value === config.direction })),
    beams: beams.map(beam => ({ value: beam.ordinal, label: beam.metadata?.label ?? `Beam ${Number(beam.ordinal ?? 0) + 1}`,
      selected: beam.ordinal === targetBeamOrdinal })),
    dispositions: Object.entries(CONST.TOKEN_DISPOSITIONS).map(([key, value]) => ({
      value, label: `foundry-beams.Automation.Disposition.${key}`, selected: value === config.disposition
    }))
  };
}

export function syncBeamAutomationFields(panel) {
  if (!panel) return;
  const enabled = panel.querySelector('[name="automationEnabled"]').checked;
  const action = panel.querySelector('[name="automationAction"]');
  action.disabled = !enabled;
  for (const group of panel.querySelectorAll("[data-automation-options]")) {
    group.hidden = group.dataset.automationOptions !== action.value;
    group.disabled = !enabled || group.hidden;
  }
}

/** Read disabled options too so switching actions retains their independent configuration. */
export function readBeamAutomation(panel, beams) {
  if (!panel) return null;
  const value = name => panel.querySelector(`[name="${name}"]`).value;
  const config = {
    enabled: panel.querySelector('[name="automationEnabled"]').checked,
    action: value("automationAction"), degrees: Number(value("automationDegrees")),
    direction: value("automationDirection"), disposition: Number(value("automationDisposition")),
    targetBeamOrdinal: value("automationTargetBeam") === "" ? null : Number(value("automationTargetBeam"))
  };
  if (!["rotate", "target"].includes(config.action)) throw new Error("Unknown beam automation action.");
  if (config.enabled && config.action === "rotate"
    && (!(config.degrees >= 0.1 && config.degrees <= 360) || !["clockwise", "counterclockwise", "random"].includes(config.direction))) {
    throw new Error("Choose a valid rotation direction and degrees between 0.1 and 360.");
  }
  if (config.enabled && config.action === "target"
    && (!Object.values(CONST.TOKEN_DISPOSITIONS).includes(config.disposition)
      || !beams.some(beam => beam.ordinal === config.targetBeamOrdinal))) {
    throw new Error("Choose a disposition and an aiming beam for targeting.");
  }
  return config;
}
