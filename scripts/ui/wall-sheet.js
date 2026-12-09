/**
 * Wall sheet integration. The wall sheet only launches the wall configuration app, using the V14 configuration sheet.
 */
import { WallBeamConfigApp } from "./WallBeamConfigApp.js";
import { logger } from "../utils/logger.js";

/**
 * Injects a launcher button into the Wall configuration sheet using the V14 render hook.
 */
export function injectBeamWallConfigButton(app, html) {
  const wallDocument = getWallDocument(app);
  if (!wallDocument) return;

  const root = html?.[0] ?? html;
  const form = root?.querySelector?.("form") ?? app.form;
  if (!form) return;

  form.querySelectorAll(".fb-wall-config-launcher").forEach(el => el.remove());

  const footer = form.querySelector("footer");
  if (!footer) {
    logger.warn("WallConfig footer not found; skipping wall beam launcher injection");
    return;
  }

  footer.insertAdjacentHTML(
    "beforebegin",
    `<fieldset class="fb-wall-config-launcher">
      <legend>${game.i18n.localize("foundry-beams.WallConfigLegend")}</legend>
      <div class="form-group">
        <label>${game.i18n.localize("foundry-beams.WallSheet.ConfigureWall")}</label>
        <button type="button" data-action="foundry-beams-configure-wall">
          <i class="fas fa-grip-lines-vertical"></i> ${game.i18n.localize("foundry-beams.WallSheet.ConfigureWallButton")}
        </button>
      </div>
    </fieldset>`
  );

  form.querySelector('[data-action="foundry-beams-configure-wall"]')?.addEventListener("click", event => {
    event.preventDefault();
    new WallBeamConfigApp({ wallDocument }).render({ force: true });
  });

  try {
    app.setPosition?.({ height: "auto" });
  } catch (_err) {
    // Best-effort only; Foundry versions differ here.
  }
}

/**
 * Extracts the WallDocument from the current WallConfig application instance.
 */
function getWallDocument(app) {
  return app?.document ?? app?.object ?? null;
}
