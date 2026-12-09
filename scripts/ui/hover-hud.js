/** Hover activation for the beam HUD. Runtime movement and rendering stay outside this UI helper. */
import { BeamStore } from "../scene/BeamStore.js";
import { BeamPermissions } from "../core/BeamPermissions.js";
import { MODULE_ID } from "../utils/constants.js";
import { openHudDialAppForToken } from "./HudDialApp.js";
import { createGmBeamHoverControls } from "./GmBeamHoverControls.js";

let hudEl = null;
let gmHudEl = null;
let activeToken = null;
let isHoveringToken = false;
let isHoveringHud = false;
let hideTimer = null;
let tickerFn = null;
let tickerOwner = null;
let initialized = false;

const HIDE_DELAY_MS = 200;

/**
 * Show the hover launcher for permitted configured dials, including beams that need switching back on.
 */
function tokenOptedIn(token) {
  const tokenDocument = token?.document;
  const scene = tokenDocument?.parent ?? canvas?.scene;
  if (!tokenDocument || !scene) return false;

  const beams = BeamStore.getForToken(scene, tokenDocument.uuid);
  return (game.user.isGM && beams.length > 0) || beams.some(beam => BeamPermissions.hasHud(beam, tokenDocument));
}

/**
 * Cancel pending launcher hiding while the pointer is over the emitter or launcher.
 */
function clearHideTimer() {
  if (!hideTimer) return;
  clearTimeout(hideTimer);
  hideTimer = null;
}

/**
 * Delay hiding so the pointer can move from the Token to the small launcher without losing it.
 */
function scheduleHide() {
  clearHideTimer();
  hideTimer = setTimeout(() => {
    if (!isHoveringToken && !isHoveringHud) {
      hideHud();
      activeToken = null;
    }
  }, HIDE_DELAY_MS);
}

/**
 * Create and bind the single shared DOM launcher once, retaining the active emitter across hover changes.
 */
function ensureHudEl() {
  if (hudEl) return hudEl;

  hudEl = document.createElement("div");
  hudEl.id = `${MODULE_ID}-hover-hud`;
  hudEl.style.position = "fixed";
  hudEl.style.zIndex = "10000";
  hudEl.style.width = "28px";
  hudEl.style.height = "28px";
  hudEl.style.display = "none";
  hudEl.style.alignItems = "center";
  hudEl.style.justifyContent = "center";
  hudEl.style.borderRadius = "6px";
  hudEl.style.cursor = "pointer";
  hudEl.style.userSelect = "none";
  hudEl.style.boxShadow = "0 2px 10px rgba(0,0,0,.35)";
  hudEl.style.background = "rgba(20,20,20,.75)";
  hudEl.style.backdropFilter = "blur(2px)";
  hudEl.innerHTML = `<i class="fas fa-sliders-h" style="color: rgba(255,255,255,.9)"></i>`;

  hudEl.addEventListener("mouseenter", () => {
    isHoveringHud = true;
    clearHideTimer();
    hudEl.style.background = "rgba(40,40,40,.85)";
  });

  hudEl.addEventListener("mouseleave", () => {
    isHoveringHud = false;
    hudEl.style.background = "rgba(20,20,20,.75)";
    if (!isHoveringToken) scheduleHide();
  });

  hudEl.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();

    const token = activeToken;
    if (!token) return;
    openHudDialAppForToken(token);
  });

  document.body.appendChild(hudEl);
  return hudEl;
}

/**
 * Reveal the shared launcher after ensuring its DOM exists.
 */
function showHud() {
  ensureHudEl();
  const tokenDocument = activeToken.document;
  hudEl.style.display = BeamStore.getForToken(tokenDocument.parent, tokenDocument.uuid)
    .some(beam => BeamPermissions.hasHud(beam, tokenDocument)) ? "flex" : "none";
  if (game.user.isGM && !gmHudEl) gmHudEl = createGmBeamHoverControls({
    getToken: () => activeToken,
    onEnter: () => { isHoveringHud = true; clearHideTimer(); },
    onLeave: () => { isHoveringHud = false; if (!isHoveringToken) scheduleHide(); }
  });
  gmHudEl?.refresh(activeToken);
}

/**
 * Hide the launcher without changing beam state or the current dial window.
 */
function hideHud() {
  if (hudEl) hudEl.style.display = "none";
  if (gmHudEl) { gmHudEl.style.display = "none"; gmHudEl.collapse(); }
  stopTicker();
}

/**
 * Transform the active Token center from canvas coordinates to a fixed browser position.
 */
function updateHudPosition() {
  if (!activeToken || (hudEl?.style.display === "none" && (!gmHudEl || gmHudEl.style.display === "none"))) return;

  const { x, y } = activeToken.center;
  const t = canvas.stage.worldTransform;

  const sx = (t.a * x) + (t.c * y) + t.tx;
  const sy = (t.b * x) + (t.d * y) + t.ty;

  const rect = canvas.app.view.getBoundingClientRect();

  hudEl.style.left = `${rect.left + sx + 22}px`;
  hudEl.style.top = `${rect.top + sy - 28}px`;
  if (gmHudEl) {
    gmHudEl.style.left = `${rect.left + sx - 22}px`;
    gmHudEl.style.top = `${rect.top + sy - 28}px`;
  }
}

/**
 * Follow Token motion while the launcher is in use, registering at most one callback.
 */
function startTicker() {
  if (tickerFn) return;
  tickerFn = () => updateHudPosition();
  tickerOwner = canvas.app.ticker;
  tickerOwner.add(tickerFn);
}

/**
 * Remove the launcher position callback when continuous tracking is no longer needed.
 */
function stopTicker() {
  if (!tickerFn) return;
  tickerOwner?.remove(tickerFn);
  tickerFn = null;
  tickerOwner = null;
}

/** Release transient hover state and its original canvas ticker before changing Scenes. */
export function resetBeamHoverHud() {
  clearHideTimer();
  stopTicker();
  hideHud();
  activeToken = null;
  isHoveringToken = false;
  isHoveringHud = false;
}

/** Hide a stale launcher when its Token or configured player controls disappear. */
export function refreshBeamHoverHud(scene) {
  if (!activeToken || activeToken.document.parent.id !== scene?.id) return;
  if (scene.tokens.get(activeToken.document.id) !== activeToken.document || !tokenOptedIn(activeToken)) resetBeamHoverHud();
  else { showHud(); updateHudPosition(); }
}

/**
 * Register Token hover and canvas pan handlers for the shared dial launcher.
 */
export function initBeamsHoverHud() {
  if (initialized) return;
  initialized = true;
  ensureHudEl();

  Hooks.on("hoverToken", (token, hovered) => {
    if (!token) return;

    if (hovered) {
      if (!tokenOptedIn(token)) return;

      isHoveringToken = true;
      if (activeToken !== token) gmHudEl?.collapse();
      activeToken = token;
      clearHideTimer();
      showHud();
      updateHudPosition();
      startTicker();
      return;
    }

    if (activeToken === token) {
      isHoveringToken = false;
      if (!isHoveringHud) scheduleHide();
    }
  });

  Hooks.on("canvasPan", () => updateHudPosition());
}
