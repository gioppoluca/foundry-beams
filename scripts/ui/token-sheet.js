/**
 * TokenConfig launcher for Scene-backed beams. Injection runs after the native
 * sheet render, so a newly inserted panel must inherit the sheet's active tab.
 * The separate TokenBeamConfigApp owns beam editing; this tab also holds the
 * token-local GM hover rotation preference.
 */
import { TokenBeamConfigApp } from "./TokenBeamConfigApp.js";
import { BeamStore } from "../scene/BeamStore.js";
import { BeamTokenReactionStore } from "../scene/BeamTokenReactionStore.js";
import { MODULE_ID } from "../utils/constants.js";
import { getGmRotationStep } from "./GmBeamHoverControls.js";
import { logger } from "../utils/logger.js";

/**
 * Replace the launcher tab with current Scene counts and restore its native
 * selection after injection. No Token or Scene data is written during render.
 */
export function injectBeamTokenConfigTab(app, html) {
  const tokenDocument = getTokenDocument(app);
  const scene = tokenDocument?.parent ?? canvas?.scene;
  if (!tokenDocument || !scene) return;

  // A form is itself array-like: form[0] is its first input, not a DOM wrapper.
  const root = html?.nodeType ? html : html?.[0];
  const form = root?.matches?.("form") ? root : root?.querySelector?.("form") ?? app.form;
  if (!form) return;

  const tabsEl =
    form.querySelector(".sheet-tabs") ??
    form.querySelector("nav.tabs") ??
    form.querySelector(".tabs");

  if (!tabsEl) {
    logger.warn("TokenConfig tabs container not found; skipping beam tab injection");
    return;
  }

  const footer = form.querySelector("footer");
  if (!footer) {
    logger.warn("TokenConfig footer not found; skipping beam tab injection");
    return;
  }

  const dataGroup = tabsEl.dataset.group ?? "sheet";
  // A native rerender may retain injected nodes. Replace both halves together,
  // after their insertion points are known, without touching other sheet tabs.
  tabsEl.querySelectorAll('[data-tab="beam"]').forEach(el => el.remove());
  form.querySelectorAll('.tab[data-tab="beam"][data-application-part="beam"]').forEach(el => el.remove());
  const beams = BeamStore.getForToken(scene, tokenDocument.uuid);
  const beamCount = beams.length;
  const activeBeamCount = beams.filter(beam => beam.enabled !== false && beam.active !== false).length;
  const hasBeams = beamCount > 0;
  const receiver = BeamTokenReactionStore.get(scene, tokenDocument.uuid);
  const reacts = receiver.isReactive || receiver.isReactiveExit;

  tabsEl.insertAdjacentHTML(
    "beforeend",
    `<a class="item" data-action="tab" data-group="${dataGroup}" data-tab="beam">
       <i class="fas fa-lightbulb"></i> ${game.i18n.localize("foundry-beams.Beam")}
     </a>`
  );

  const tabContent = `
    <div class="tab scrollable" data-group="${dataGroup}" data-tab="beam" data-application-part="beam">
      <div class="form-group">
        <label>${game.i18n.localize("foundry-beams.TokenSheet.HasBeams")}</label>
        <span>${hasBeams ? game.i18n.localize("foundry-beams.Yes") : game.i18n.localize("foundry-beams.No")}</span>
      </div>
      <div class="form-group">
        <label>${game.i18n.localize("foundry-beams.TokenSheet.BeamCount")}</label>
        <span>${beamCount}</span>
      </div>
      <div class="form-group">
        <label>${game.i18n.localize("foundry-beams.TokenSheet.ActiveBeamCount")}</label>
        <span>${activeBeamCount}</span>
      </div>
      <div class="form-group">
        <label>${game.i18n.localize("foundry-beams.TokenSheet.Receiver")}</label>
        <span>${game.i18n.localize(reacts ? "foundry-beams.Yes" : "foundry-beams.No")}</span>
      </div>
      ${game.user.isGM ? `<div class="form-group">
        <label>${game.i18n.localize("foundry-beams.GMHover.RotationStep")}</label>
        <input type="number" name="flags.${MODULE_ID}.gmRotationStep" data-dtype="Number"
          value="${getGmRotationStep(tokenDocument)}" min="1" max="180" step="1">
        <p class="hint">${game.i18n.localize("foundry-beams.GMHover.RotationStepHint")}</p>
      </div>` : ""}
      <div class="form-group">
        ${game.user.isGM ? `<button type="button" data-action="foundry-beams-configure">
          <i class="fas fa-cog"></i> ${game.i18n.localize("foundry-beams.TokenSheet.ConfigureBeams")}
        </button>` : '<p class="notes">Beam configuration is managed by the GM. Use the configured beam HUD for player controls.</p>'}
      </div>
    </div>
  `;

  footer.insertAdjacentHTML("beforebegin", tabContent);

  form.querySelector('[data-action="foundry-beams-configure"]')?.addEventListener("click", event => {
    event.preventDefault();
    new TokenBeamConfigApp({ tokenDocument, scene }).render({ force: true });
  });

  // ApplicationV2 keeps selection in tabGroups, not the former _tabs array.
  // On reopen it may already report "beam" while these replacement nodes have
  // no active class. Force native reconciliation even when the ID is unchanged.
  // Keep another selected tab intact and leave sizing to the current render.
  if (app.tabGroups?.[dataGroup] === "beam") {
    app.changeTab("beam", dataGroup, { force: true, navElement: tabsEl, updatePosition: false });
  }
}

/**
 * Extracts the TokenDocument from the current TokenConfig application instance.
 */
function getTokenDocument(app) {
  return app?.document ?? app?.object ?? app?.token?.document ?? app?.token ?? null;
}
