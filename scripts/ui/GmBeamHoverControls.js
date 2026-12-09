/** GM-only quick controls; mutations use the existing public beam API. */
import { BeamStore } from "../scene/BeamStore.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

/** Token-local preference, independent of the player dial's configured steps. */
export function getGmRotationStep(tokenDocument) {
  const value = Number(tokenDocument?.getFlag(MODULE_ID, "gmRotationStep"));
  return Number.isFinite(value) && value >= 1 && value <= 180 ? value : 15;
}

/** One shared launcher follows the same active Token and hover lifetime as the player launcher. */
export function createGmBeamHoverControls({ getToken, onEnter, onLeave }) {
  const root = document.createElement("div");
  root.id = `${MODULE_ID}-gm-hover-hud`;
  root.className = "fb-gm-hover-hud";
  root.style.display = "none";
  const launcher = makeButton("fa-cog", "foundry-beams.GMHover.Open");
  launcher.setAttribute("aria-expanded", "false");
  const panel = document.createElement("div");
  panel.className = "fb-gm-hover-panel";
  panel.id = `${MODULE_ID}-gm-hover-panel`;
  panel.hidden = true;
  launcher.setAttribute("aria-controls", panel.id);
  root.append(launcher, panel);
  root.addEventListener("mouseenter", onEnter);
  root.addEventListener("mouseleave", onLeave);
  root.addEventListener("pointerdown", event => event.stopPropagation());
  const pending = new Set();

  root.refresh = token => {
    const tokenDocument = token?.document;
    const scene = tokenDocument?.parent;
    const beams = game.user.isGM && scene?.tokens.get(tokenDocument.id) === tokenDocument
      ? BeamStore.getForToken(scene, tokenDocument.uuid).sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0)) : [];
    root.style.display = beams.length ? "flex" : "none";
    if (!beams.length) { panel.hidden = true; launcher.setAttribute("aria-expanded", "false"); }
    panel.replaceChildren();
    for (const beam of beams) {
      const row = document.createElement("div");
      row.className = "fb-gm-hover-row";
      const label = document.createElement("span");
      label.textContent = beam.metadata?.label ?? `Beam ${Number(beam.ordinal ?? 0) + 1}`;
      label.title = label.textContent;
      const minus = makeButton("fa-rotate-left", "foundry-beams.GMHover.RotateMinus");
      const plus = makeButton("fa-rotate-right", "foundry-beams.GMHover.RotatePlus");
      const emitting = beam.enabled !== false && beam.active !== false;
      const power = makeButton("fa-power-off", emitting ? "foundry-beams.GMHover.SwitchOff" : "foundry-beams.GMHover.SwitchOn");
      minus.dataset.operation = "minus"; plus.dataset.operation = "plus"; power.dataset.operation = "power";
      power.classList.toggle("fb-gm-hover-on", emitting);
      power.setAttribute("aria-pressed", String(emitting));
      for (const button of [minus, plus, power]) {
        button.dataset.beamId = beam.id;
        button.disabled = pending.has(beam.id) || pending.has(tokenDocument.uuid);
      }
      row.append(label, minus, plus, power); panel.append(row);
    }
  };
  root.collapse = () => { panel.hidden = true; launcher.setAttribute("aria-expanded", "false"); };
  launcher.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation();
    if (!game.user.isGM) return;
    root.refresh(getToken());
    panel.hidden = !panel.hidden;
    launcher.setAttribute("aria-expanded", String(!panel.hidden));
  });
  panel.addEventListener("click", async event => {
    event.preventDefault(); event.stopPropagation();
    const button = event.target.closest?.("button[data-beam-id]");
    const token = getToken(), tokenDocument = token?.document, scene = tokenDocument?.parent;
    if (!game.user.isGM || !button || !scene || scene.tokens.get(tokenDocument.id) !== tokenDocument) return;
    const id = button.dataset.beamId;
    if (pending.has(id) || pending.has(tokenDocument.uuid) || !BeamStore.getForToken(scene, tokenDocument.uuid).some(beam => beam.id === id)) return;
    const operation = button.dataset.operation;
    const api = game.modules.get(MODULE_ID).api;
    const pendingKey = operation === "power" ? id : tokenDocument.uuid;
    pending.add(pendingKey); root.refresh(token);
    try {
      if (operation === "power") await api.toggleBeamEmission(id, { scene });
      else await api.rotateEmitterBy(tokenDocument, (operation === "minus" ? -1 : 1) * getGmRotationStep(tokenDocument), { scene });
    } catch (error) {
      logger.warn("GM hover beam command failed", { id, error: error.message });
      ui.notifications?.error(error.message);
    } finally {
      pending.delete(pendingKey);
      // A command can complete after the pointer has moved to another emitter.
      if (getToken() === token && root.style.display !== "none") root.refresh(token);
    }
  });
  document.body.append(root);
  return root;
}

function makeButton(icon, key) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = game.i18n.localize(key);
  button.setAttribute("aria-label", button.title);
  button.innerHTML = `<i class="fas ${icon}"></i>`;
  return button;
}
