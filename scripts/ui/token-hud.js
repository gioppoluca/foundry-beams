/** Native Token HUD entry points share the same access rules and command service as hover dials. */
import { BeamService } from "../core/BeamService.js";
import { BeamStore } from "../scene/BeamStore.js";
import { BeamPermissions } from "../core/BeamPermissions.js";
import { openHudDialAppForToken } from "./HudDialApp.js";
import { MODULE_ID } from "../utils/constants.js";
import { logger } from "../utils/logger.js";

let activePalette = null;

/** Bind to V14's HUD document first; a different controlled Token must never replace the bound emitter. */
export function injectBeamTokenHud(app, html, data = {}) {
  try {
    const bound = app?.document ?? app?.object?.document ?? canvas.tokens?.get?.(data._id)?.document;
    if (!bound?.uuid || !bound.parent) return;
    const root = html?.[0] ?? html ?? app.element;
    const right = root?.querySelector?.(".col.right") ?? root?.querySelector?.(".right");
    if (!right) {
      logger.debug("Token HUD control column not found", { tokenUuid: bound.uuid });
      return;
    }
    if (activePalette?.root === root && activePalette.tokenDocument === bound) {
      renderControls(activePalette);
      return;
    }
    right.querySelector(".fb-token-hud-controls")?.remove();
    const wrapper = document.createElement("div");
    wrapper.classList.add("fb-token-hud-controls");

    const open = document.createElement("button");
    open.type = "button"; open.id = `${MODULE_ID}-hud-open`;
    open.classList.add("control-icon", "fb-token-hud-button");
    open.title = game.i18n.localize("foundry-beams.HUD.OpenControls");
    open.setAttribute("aria-label", open.title);
    open.innerHTML = '<i class="fas fa-sliders-h"></i>';
    open.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      if (BeamStore.getForToken(bound.parent, bound.uuid).some(beam => BeamPermissions.hasHud(beam, bound))) {
        openHudDialAppForToken(bound.object ?? app.object);
      }
    });

    const button = document.createElement("div");
    button.classList.add("control-icon", "fb-token-hud-button");
    button.id = `${MODULE_ID}-hud-btn`;
    button.title = game.i18n.localize("foundry-beams.HUD.ToggleBeamPalette");
    button.innerHTML = '<i class="fas fa-lightbulb"></i>';
    const panel = document.createElement("div");
    panel.classList.add("fb-token-hud-beam-palette"); panel.hidden = true;
    const view = { app, root, wrapper, open, button, scene: bound.parent, tokenDocument: bound, panel, pending: new Set() };
    activePalette = view;
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation(); panel.hidden = !panel.hidden;
    });
    panel.addEventListener("click", async event => {
      const item = event.target.closest?.("[data-beam-id]");
      if (!item || view.pending.has(item.dataset.beamId)) return;
      event.preventDefault(); event.stopPropagation();
      const id = item.dataset.beamId;
      view.pending.add(id); renderControls(view);
      try { await BeamService.controlBeam(id, "power", {}, { scene: view.scene }); }
      catch (error) {
        logger.warn("Beam palette command failed", { id, error: error.message });
        ui.notifications?.error(error.message);
      } finally {
        view.pending.delete(id);
        if (activePalette === view) renderControls(view);
      }
    });
    button.append(panel); wrapper.append(open, button); right.append(wrapper);
    renderControls(view);
  } catch (error) { logger.warn("Failed to render token beam HUD", { error: error.message }); }
}

/** Reconcile the existing HUD even when it was opened before any beam or permission was configured. */
export function refreshBeamTokenHud(scene) {
  if (!activePalette || activePalette.scene.id !== scene?.id) return;
  if (activePalette.wrapper.isConnected === false) { activePalette = null; return; }
  renderControls(activePalette);
}

/** Drop the last Scene-bound palette reference on canvas teardown. */
export function clearBeamTokenHud() {
  activePalette = null;
}

/** Derive icon visibility and palette state from current native Documents, never an RPC result. */
function renderControls(view) {
  const live = view.scene.tokens.get(view.tokenDocument.id) === view.tokenDocument;
  const beams = live ? BeamStore.getForToken(view.scene, view.tokenDocument.uuid)
    .filter(beam => BeamPermissions.canControl(beam, view.tokenDocument))
    .sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0)) : [];
  view.open.hidden = !beams.some(beam => BeamPermissions.hasHud(beam, view.tokenDocument));
  view.button.hidden = !beams.length;
  view.wrapper.hidden = view.open.hidden && view.button.hidden;
  if (view.wrapper.hidden) view.panel.hidden = true;
  view.panel.innerHTML = "";
  for (const beam of beams) {
    const emitting = beam.enabled !== false && beam.active !== false, item = document.createElement("button");
    item.type = "button";
    item.classList.add("fb-token-hud-beam-palette__item");
    item.classList.toggle("fb-token-hud-beam-palette__item--active", emitting);
    item.classList.toggle("fb-token-hud-beam-palette__item--inactive", !emitting);
    item.dataset.beamId = beam.id; item.disabled = view.pending.has(beam.id);
    item.title = `${beam.metadata?.label ?? `Beam ${beam.ordinal + 1}`} — ${emitting ? "active" : "inactive"}`;
    item.innerHTML = `<i class="${emitting ? "fas" : "far"} fa-lightbulb"></i><span>${beam.ordinal + 1}</span>`;
    view.panel.append(item);
  }
}
