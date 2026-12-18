/**
 * forge-ha Static GitHub Pages Home Assistant Sandbox Harness
 *
 * Runs 100% in-memory in any static browser environment (GitHub Pages / local HTTP)
 * with zero external CDN imports:
 *   1. Registers lightweight `<ha-card>`, `<hui-panel-view>`, `<ha-entity-picker>`,
 *      `<ha-icon-picker>`, and `<ha-selector>` shims + `window.loadCardHelpers()`.
 *   2. Emulates a reference-diffed Home Assistant `hass` object with 5 interactive fake entity
 *      domains (`light`, `weather` + `sun`, `sensor` + `binary_sensor`, `climate`, `media_player`),
 *      localized `formatEntity*` helpers, and `sessionStorage`-backed `frontend/*_user_data`.
 *   3. Emulates Python Custom Integration WebSocket APIs (`<domain>/get_state`, `<domain>/subscribe`,
 *      `<domain>/mutate`, `<domain>/household_users`), custom `<domain>.*` Python services, ACLs, and
 *      authenticated `/api/<domain>/image` uploads & signed URLs in memory.
 */

function deepClone(val) {
  if (val === null || typeof val !== "object") return val;
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(val);
    } catch (_) {}
  }
  return JSON.parse(JSON.stringify(val));
}

function nowIso() {
  return new Date().toISOString();
}

function escapeSandboxHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------------- */
/* 1. Lightweight `<ha-card>`, `<hui-panel-view>`, `<ha-selector>` & Helpers  */
/* -------------------------------------------------------------------------- */

const SANDBOX_FALLBACK_MDI_PATH =
  "M12,2A10,10 0 1,0 22,12A10,10 0 0,0 12,2M12,4A8,8 0 1,1 4,12A8,8 0 0,1 12,4M11,7V13H13V7H11M11,15V17H13V15H11Z";

const SANDBOX_MDI_PATHS = Object.freeze({
  "mdi:cog":
    "M12,15.5A3.5,3.5 0 0,1 8.5,12A3.5,3.5 0 0,1 12,8.5A3.5,3.5 0 0,1 15.5,12A3.5,3.5 0 0,1 12,15.5M19.43,12.97C19.47,12.65 19.5,12.33 19.5,12C19.5,11.67 19.47,11.34 19.43,11L21.54,9.37C21.73,9.22 21.78,8.95 21.66,8.73L19.66,5.27C19.54,5.05 19.27,4.96 19.05,5.05L16.56,6.05C16.04,5.66 15.5,5.32 14.87,5.07L14.5,2.42C14.46,2.18 14.25,2 14,2H10C9.75,2 9.54,2.18 9.5,2.42L9.13,5.07C8.5,5.32 7.96,5.66 7.44,6.05L4.95,5.05C4.73,4.96 4.46,5.05 4.34,5.27L2.34,8.73C2.21,8.95 2.27,9.22 2.46,9.37L4.57,11C4.53,11.34 4.5,11.67 4.5,12C4.5,12.33 4.53,12.65 4.57,12.97L2.46,14.63C2.27,14.78 2.21,15.05 2.34,15.27L4.34,18.73C4.46,18.95 4.73,19.03 4.95,18.95L7.44,17.94C7.96,18.34 8.5,18.68 9.13,18.93L9.5,21.58C9.54,21.82 9.75,22 10,22H14C14.25,22 14.46,21.82 14.5,21.58L14.87,18.93C15.5,18.67 16.04,18.34 16.56,17.94L19.05,18.95C19.27,19.03 19.54,18.95 19.66,18.73L21.66,15.27C21.78,15.05 21.73,14.78 21.54,14.63L19.43,12.97Z",
  "mdi:close":
    "M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z",
  "mdi:restore":
    "M13,3A9,9 0 0,0 4,12H1L4.89,15.89L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3Z",
  "mdi:shield-lock-outline":
    "M21,11C21,16.55 17.16,21.74 12,23C6.84,21.74 3,16.55 3,11V5L12,1L21,5V11M12,21C15.75,20 19,15.54 19,11.22V6.3L12,3.18L5,6.3V11.22C5,15.54 8.25,20 12,21M14.8,11V9.5C14.8,8.1 13.4,7 12,7C10.6,7 9.2,8.1 9.2,9.5V11C8.6,11 8,11.6 8,12.2V15.7C8,16.4 8.6,17 9.2,17H14.7C15.4,17 16,16.4 16,15.8V12.3C16,11.6 15.4,11 14.8,11M13.5,11H10.5V9.5C10.5,8.7 11.2,8.2 12,8.2C12.8,8.2 13.5,8.7 13.5,9.5V11Z",
  "mdi:lock-outline":
    "M12,17C10.89,17 10,16.1 10,15C10,13.89 10.89,13 12,13A2,2 0 0,1 14,15A2,2 0 0,1 12,17M18,20V10H6V20H18M18,8A2,2 0 0,1 20,10V20A2,2 0 0,1 18,22H6C4.89,22 4,21.1 4,20V10C4,8.89 4.89,8 6,8H7V6A5,5 0 0,1 12,1A5,5 0 0,1 17,6V8H18M12,3A3,3 0 0,0 9,6V8H15V6A3,3 0 0,0 12,3Z",
  "mdi:play": "M8,5.14V19.14L19,12.14L8,5.14Z",
  "mdi:timer-sand":
    "M6,2H18V8H18V8L14,12L18,16V16H18V22H6V16H6V16L10,12L6,8V8H6V2M16,16.5L12,12.5L8,16.5V20H16V16.5M12,11.5L16,7.5V4H8V7.5L12,11.5M10,6H14V6.75L12,8.75L10,6.75V6Z",
  "mdi:open-in-new":
    "M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z",
  "mdi:console-network":
    "M15,20A1,1 0 0,0 14,19H13V17H17A2,2 0 0,0 19,15V5A2,2 0 0,0 17,3H7A2,2 0 0,0 5,5V15A2,2 0 0,0 7,17H11V19H10A1,1 0 0,0 9,20H2V22H9A1,1 0 0,0 10,23H14A1,1 0 0,0 15,22H22V20H15M7,15V5H17V15H7M8,7.41L10.59,10L8,12.59L9.41,14L13.41,10L9.41,6L8,7.41M12,12V14H16V12H12Z",
  "mdi:ceiling-light": "M8 9H16L21 16H3L8 9M11 2H13V7H11V2M12 19A3 3 0 0 0 15 16H9A3 3 0 0 0 12 19Z",
  "mdi:flash": "M7 2V13H10V22L17 10H13L17 2H7Z",
  "mdi:lightning-bolt": "M11 15H6L13 1V9H18L11 23V15Z",
  "mdi:motion-sensor":
    "M10 2A2 2 0 0 1 12 4A2 2 0 0 1 10 6A2 2 0 0 1 8 4A2 2 0 0 1 10 2M15.89 8.11C15.5 7.72 14.83 7 13.53 7H11C9.6 7 8.5 5.9 8.5 4.5H7C7 6.45 8.27 8.1 10 8.7V13.5L7.2 16.3L8.6 17.7L12 14.3V10H13.1L15.1 12H18V10.5H15.8L14.5 9.2M18.5 3.5L17.4 4.6C18.4 5.6 19 7 19 8.5H20.5C20.5 6.6 19.7 4.8 18.5 3.5M16.3 5.7L15.2 6.8C15.7 7.3 16 8 16 8.5H17.5C17.5 7.4 17 6.4 16.3 5.7Z",
  "mdi:speaker-wireless":
    "M12 12A3 3 0 0 0 9 15A3 3 0 0 0 12 18A3 3 0 0 0 15 15A3 3 0 0 0 12 12M12 20A5 5 0 0 1 7 15A5 5 0 0 1 12 10A5 5 0 0 1 17 15A5 5 0 0 1 12 20M12 4A2 2 0 0 1 14 6A2 2 0 0 1 12 8C10.89 8 10 7.1 10 6C10 4.89 10.89 4 12 4M17 2H7C5.89 2 5 2.89 5 4V20A2 2 0 0 0 7 22H17A2 2 0 0 0 19 20V4C19 2.89 18.1 2 17 2Z",
  "mdi:thermometer":
    "M15 13V5A3 3 0 0 0 9 5V13A5 5 0 1 0 15 13M12 4A1 1 0 0 1 13 5V8H11V5A1 1 0 0 1 12 4Z",
  "mdi:weather-partly-cloudy":
    "M12.74 5.47C15.1 6.5 16.35 9.03 15.92 11.46C17.19 12.56 18 14.19 18 16V16.17C19.65 16.58 21 18.14 21 20A4 4 0 0 1 17 24H6A5 5 0 0 1 1 19C1 16.36 3.06 14.22 5.65 14.03C6.63 11.67 8.95 10 11.67 10C12.35 10 13 10.11 13.62 10.31C13.86 8.7 13 7.05 11.45 6.37C9.9 5.69 8.1 6.24 7.21 7.64L5.53 6.57C7 4.24 10.03 4.29 12.74 5.47M12 2L13.09 4.26L15.5 4.63L13.75 6.34L14.18 8.75L12 7.61L9.82 8.75L10.25 6.34L8.5 4.63L10.91 4.26L12 2Z",
  "mdi:white-balance-sunny":
    "M3.55 19.09L4.96 20.5L6.76 18.71L5.34 17.29M12 6C8.69 6 6 8.69 6 12S8.69 18 12 18 18 15.31 18 12C18 8.68 15.31 6 12 6M20 13H23V11H20M17.24 18.71L19.04 20.5L20.45 19.09L18.66 17.29M20.45 5L19.04 3.6L17.24 5.39L18.66 6.81M13 1H11V4H13M6.76 5.39L4.96 3.6L3.55 5L5.34 6.81L6.76 5.39M1 13H4V11H1M13 20H11V23H13",
  "mdi:gauge":
    "M12 16A3 3 0 0 1 9 13C9 11.88 9.61 10.9 10.5 10.39L20.21 4.77L14.68 14.35C14.18 15.33 13.17 16 12 16M12 3C13.81 3 15.5 3.5 16.97 4.32L14.87 5.53C14 5.19 13 5 12 5A8 8 0 0 0 4 13C4 15.21 4.89 17.21 6.34 18.65H6.35C6.74 19.04 6.74 19.67 6.35 20.06C5.96 20.45 5.32 20.45 4.93 20.07V20.07C3.12 18.26 2 15.76 2 13A10 10 0 0 1 12 3M22 13C22 15.76 20.88 18.26 19.07 20.07V20.07C18.68 20.45 18.05 20.45 17.66 20.06C17.27 19.67 17.27 19.04 17.66 18.65V18.65C19.11 17.2 20 15.21 20 13C20 12 19.81 11 19.46 10.1L20.67 8C21.5 9.5 22 11.18 22 13Z",
  "mdi:water-percent":
    "M12 3.25C12 3.25 6 10 6 14C6 17.32 8.69 20 12 20A6 6 0 0 0 18 14C18 10 12 3.25 12 3.25M14.47 9.97L15.53 11.03L9.53 17.03L8.47 15.97M9.75 10A1.25 1.25 0 0 1 11 11.25A1.25 1.25 0 0 1 9.75 12.5A1.25 1.25 0 0 1 8.5 11.25A1.25 1.25 0 0 1 9.75 10M14.25 14.5A1.25 1.25 0 0 1 15.5 15.75A1.25 1.25 0 0 1 14.25 17A1.25 1.25 0 0 1 13 15.75A1.25 1.25 0 0 1 14.25 14.5Z",
  "mdi:battery-high":
    "M16 18H8V6H16M16.67 4H15V2H9V4H7.33A1.33 1.33 0 0 0 6 5.33V20.67C6 21.4 6.6 22 7.33 22H16.67A1.33 1.33 0 0 0 18 20.67V5.33C18 4.6 17.4 4 16.67 4M15 14H9V17H15V14M15 10H9V13H15V10Z",
  "mdi:solar-power":
    "M4 2H20L22 14H2L4 2M4.24 10H9.67L9.89 6H4.91L4.24 10M14.11 6L14.33 10H19.76L19.09 6H14.11M11.67 10H12.33L12.11 6H11.89L11.67 10M11 16H13V20H17V22H7V20H11V16Z",
  "mdi:hvac":
    "M12 2A10 10 0 1 0 22 12A10 10 0 0 0 12 2M12 4A8 8 0 0 1 19.93 11H15.82A4 4 0 0 0 13 8.18V4.07A8 8 0 0 1 12 4M11 4.07V8.18A4 4 0 0 0 8.18 11H4.07A8 8 0 0 1 11 4.07M12 10A2 2 0 1 1 10 12A2 2 0 0 1 12 10M4.07 13H8.18A4 4 0 0 0 11 15.82V19.93A8 8 0 0 1 4.07 13M13 19.93V15.82A4 4 0 0 0 15.82 13H19.93A8 8 0 0 1 13 19.93Z",
  "mdi:chart-bar": "M22 21H2V3H4V19H6V10H10V19H12V6H16V19H18V14H22V21Z",
  "mdi:chart-line": "M16 11.78L20.24 4.45L21.97 5.45L16.74 14.5L10.23 10.75L5.46 19H22V21H2V3H4V17.54L9.5 8L16 11.78Z",
  "mdi:chart-donut":
    "M13 2.05V5.08C16.39 5.57 19 8.47 19 12C19 12.9 18.82 13.75 18.5 14.54L21.12 16.07C21.68 14.83 22 13.45 22 12C22 6.82 18.05 2.55 13 2.05M12 19A7 7 0 0 1 5 12C5 8.47 7.61 5.57 11 5.08V2.05C5.94 2.55 2 6.81 2 12A10 10 0 0 0 17.66 20.24L16.05 17.57C14.9 18.47 13.5 19 12 19Z",
  "mdi:home-lightning-bolt": "M12 3L2 12H5V20H19V12H22L12 3M11.5 18V14H9L12.5 7V11H15L11.5 18Z",
  "mdi:sofa":
    "M4 11V8A3 3 0 0 1 7 5H17A3 3 0 0 1 20 8V11A2 2 0 0 1 22 13V18H20V16H4V18H2V13A2 2 0 0 1 4 11M6 8V11H18V8A1 1 0 0 0 17 7H7A1 1 0 0 0 6 8Z",
  "mdi:cart-outline":
    "M17 18A2 2 0 0 1 19 20A2 2 0 0 1 17 22C15.89 22 15 21.1 15 20C15 18.89 15.89 18 17 18M1 2H4.27L5.21 4H20A1 1 0 0 1 21 5C21 5.17 20.95 5.34 20.88 5.5L17.3 11.97C16.96 12.58 16.3 13 15.55 13H8.1L7.2 14.63L7.17 14.75A0.25 0.25 0 0 0 7.42 15H19V17H7C5.89 17 5 16.1 5 15C5 14.65 5.09 14.32 5.24 14.04L6.6 11.59L3 4H1V2M7 18A2 2 0 0 1 9 20A2 2 0 0 1 7 22C5.89 22 5 21.1 5 20C5 18.89 5.89 18 7 18M16 11L18.78 6H6.14L8.5 11H16Z",
});

function resolveSandboxMdiPath(iconName) {
  const clean = String(iconName || "").trim();
  if (!clean) return SANDBOX_FALLBACK_MDI_PATH;
  if (SANDBOX_MDI_PATHS[clean]) return SANDBOX_MDI_PATHS[clean];
  if (clean.endsWith("-outline")) {
    const base = clean.slice(0, -8);
    if (SANDBOX_MDI_PATHS[base]) return SANDBOX_MDI_PATHS[base];
  } else if (SANDBOX_MDI_PATHS[`${clean}-outline`]) {
    return SANDBOX_MDI_PATHS[`${clean}-outline`];
  }
  return SANDBOX_FALLBACK_MDI_PATH;
}

function inferSandboxEntityIcon(entityId, stateObj) {
  const explicit = stateObj?.attributes?.icon;
  if (explicit && SANDBOX_MDI_PATHS[explicit]) return explicit;
  const domain = String(entityId || "").split(".")[0];
  const dc = String(stateObj?.attributes?.device_class || "").toLowerCase();
  if (domain === "light") return "mdi:ceiling-light";
  if (domain === "weather") return "mdi:weather-partly-cloudy";
  if (domain === "sun") return "mdi:white-balance-sunny";
  if (domain === "climate" || dc === "temperature") return "mdi:thermometer";
  if (domain === "media_player") return "mdi:speaker-wireless";
  if (domain === "binary_sensor" || dc === "occupancy" || dc === "motion") return "mdi:motion-sensor";
  if (dc === "power") return "mdi:flash";
  if (dc === "energy") return "mdi:solar-power";
  if (dc === "humidity") return "mdi:water-percent";
  if (dc === "battery") return "mdi:battery-high";
  return "mdi:gauge";
}

function renderSandboxMdiSvg(iconName) {
  const path = resolveSandboxMdiPath(iconName);
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

function formatSandboxEntityPreview(hass, stateObj) {
  if (!stateObj) return "";
  const domain = String(stateObj.entity_id || "").split(".")[0];
  const attrs = stateObj.attributes || {};
  const unit = attrs.unit_of_measurement || attrs.temperature_unit || "";
  if (domain === "climate" && attrs.current_temperature !== undefined) {
    return `${attrs.current_temperature} ${unit || hass?.config?.unit_system?.temperature || "°C"}`;
  }
  if (domain === "weather" && attrs.temperature !== undefined) {
    return `${stateObj.state} · ${attrs.temperature}${unit || "°C"}`;
  }
  if (domain === "light") {
    if (stateObj.state === "on" && attrs.brightness !== undefined) {
      return `on · ${Math.round((Number(attrs.brightness) / 255) * 100)}%`;
    }
    return String(stateObj.state || "");
  }
  if (domain === "sun" && attrs.elevation !== undefined) {
    return `${attrs.elevation}°`;
  }
  if (typeof hass?.formatEntityState === "function") {
    try {
      return hass.formatEntityState(stateObj);
    } catch (_) {}
  }
  return unit ? `${stateObj.state} ${unit}` : String(stateObj.state ?? "");
}

const SANDBOX_COMBO_STYLES = `
  :host {
    display: block;
    width: 100%;
    box-sizing: border-box;
    font-family: var(--ha-font-family-body, system-ui, -apple-system, sans-serif);
    color: var(--primary-text-color, #212121);
  }
  .sbx-picker-label {
    display: block;
    font-size: 12px;
    font-weight: 500;
    color: var(--secondary-text-color, #616161);
    margin-bottom: 4px;
  }
  .sbx-picker-label[hidden] {
    display: none;
  }
  .sbx-combo {
    position: relative;
    width: 100%;
  }
  .sbx-combo-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }
  input[type="text"],
  input[type="number"],
  textarea,
  select {
    width: 100%;
    box-sizing: border-box;
    padding: 7px 52px 7px 10px;
    border-radius: 8px;
    border: 1px solid var(--input-idle-line-color, var(--divider-color, rgba(0, 0, 0, 0.24)));
    background: var(--ha-card-background, var(--card-background-color, #ffffff));
    color: var(--primary-text-color, #212121);
    font-family: inherit;
    font-size: 12.5px;
    outline: none;
  }
  input[type="number"],
  textarea,
  select {
    padding-inline-end: 10px;
  }
  input:focus,
  textarea:focus,
  select:focus {
    border-color: var(--primary-color, #03a9f4);
  }
  input:focus-visible,
  textarea:focus-visible,
  select:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }
  input:disabled,
  textarea:disabled,
  select:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .sbx-combo-actions {
    position: absolute;
    inset-inline-end: 4px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .sbx-combo-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--secondary-text-color, #616161);
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
  }
  .sbx-combo-btn:hover {
    background: var(--secondary-background-color, rgba(0, 0, 0, 0.06));
    color: var(--primary-text-color, #212121);
  }
  .sbx-combo-btn[hidden] {
    display: none;
  }
  .sbx-combo-menu {
    display: none;
    position: absolute;
    top: calc(100% + 4px);
    inset-inline: 0;
    max-height: 220px;
    overflow-y: auto;
    z-index: 90;
    padding: 4px;
    border-radius: 9px;
    border: 1px solid var(--ha-card-border-color, var(--divider-color, rgba(0, 0, 0, 0.18)));
    background: var(--ha-card-background, var(--card-background-color, #ffffff));
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
  }
  .sbx-combo-menu[data-open="true"] {
    display: block;
  }
  .sbx-combo-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    cursor: pointer;
    color: var(--primary-text-color, #212121);
  }
  .sbx-combo-opt:hover,
  .sbx-combo-opt[data-active="true"] {
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 15%, transparent);
  }
  .sbx-combo-opt[data-selected="true"] {
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 22%, transparent);
  }
  .sbx-combo-opt-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .sbx-combo-opt-icon {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    color: var(--state-icon-color, var(--primary-color, #03a9f4));
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .sbx-combo-opt-icon svg {
    width: 18px;
    height: 18px;
    fill: currentColor;
  }
  .sbx-combo-opt-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .sbx-combo-opt-title {
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sbx-combo-opt-sub {
    font-size: 10.5px;
    color: var(--secondary-text-color, #616161);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sbx-combo-opt-badge {
    font-size: 10.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--secondary-background-color, rgba(0, 0, 0, 0.08));
    color: var(--secondary-text-color, #616161);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .sbx-combo-empty {
    padding: 8px 10px;
    font-size: 11.5px;
    color: var(--secondary-text-color, #616161);
  }
  .sbx-helper {
    margin-top: 3px;
    font-size: 11px;
    color: var(--secondary-text-color, #616161);
  }
  .sbx-helper[hidden] {
    display: none;
  }
`;

if (!customElements.get("ha-card")) {
  class ForgeSandboxHaCard extends HTMLElement {
    static get observedAttributes() {
      return ["header", "outlined"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            background: var(--ha-card-background, var(--card-background-color, #ffffff));
            box-shadow: var(--ha-card-box-shadow, 0 2px 6px rgba(0, 0, 0, 0.08));
            box-sizing: border-box;
            border-radius: var(--ha-card-border-radius, 12px);
            color: var(--primary-text-color, #212121);
            display: block;
            transition: all 0.2s ease-out;
            position: relative;
            border-width: var(--ha-card-border-width, 1px);
            border-style: solid;
            border-color: var(--ha-card-border-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
          }
          .card-header {
            color: var(--ha-card-header-color, var(--primary-text-color, #212121));
            font-family: var(--ha-card-header-font-family, inherit);
            font-size: var(--ha-card-header-font-size, 22px);
            font-weight: 500;
            letter-spacing: -0.012em;
            line-height: 28px;
            padding: 16px 16px 8px;
            display: none;
          }
          :host([header]) .card-header {
            display: block;
          }
        </style>
        <div class="card-header" part="header"></div>
        <slot></slot>
      `;
    }

    connectedCallback() {
      this._syncHeader();
    }

    attributeChangedCallback() {
      this._syncHeader();
    }

    _syncHeader() {
      const el = this.shadowRoot?.querySelector(".card-header");
      if (!el) return;
      const text = this.getAttribute("header") || "";
      el.textContent = text;
      el.style.display = text ? "block" : "none";
    }
  }
  customElements.define("ha-card", ForgeSandboxHaCard);
}

if (!customElements.get("ha-icon")) {
  class ForgeSandboxHaIcon extends HTMLElement {
    static get isForgeSandboxShim() {
      return true;
    }

    static get observedAttributes() {
      return ["icon"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._icon = "";
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: var(--mdc-icon-size, 24px);
            height: var(--mdc-icon-size, 24px);
            line-height: 0;
            vertical-align: middle;
          }
          svg {
            width: 100%;
            height: 100%;
            display: block;
            fill: currentColor;
          }
        </style>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path /></svg>
      `;
      this._pathEl = this.shadowRoot.querySelector("path");
    }

    connectedCallback() {
      this._syncIcon();
    }

    attributeChangedCallback() {
      this._syncIcon();
    }

    set icon(val) {
      const next = val ? String(val) : "";
      this._icon = next;
      if (this.getAttribute("icon") !== next) {
        if (next) {
          this.setAttribute("icon", next);
        } else {
          this.removeAttribute("icon");
        }
      } else {
        this._syncIcon();
      }
    }

    get icon() {
      return this._icon || this.getAttribute("icon") || "";
    }

    _syncIcon() {
      if (!this._pathEl) return;
      const name = this._icon || this.getAttribute("icon") || "";
      this._pathEl.setAttribute("d", resolveSandboxMdiPath(name));
    }
  }
  customElements.define("ha-icon", ForgeSandboxHaIcon);
}

if (!customElements.get("hui-panel-view")) {
  class ForgeSandboxPanelView extends HTMLElement {
    constructor() {
      super();
      this.isPanel = true;
    }
  }
  customElements.define("hui-panel-view", ForgeSandboxPanelView);
}

if (!customElements.get("ha-entity-picker")) {
  class ForgeSandboxHaEntityPicker extends HTMLElement {
    static get isForgeSandboxShim() {
      return true;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._hass = null;
      this._value = "";
      this._label = "";
      this._placeholder = "Search or select entity...";
      this._helper = "";
      this._disabled = false;
      this._required = false;
      this._allowCustomEntity = true;
      this._includeDomains = null;
      this._excludeDomains = null;
      this._includeDeviceClasses = null;
      this._entityFilter = null;
      this._isOpen = false;
      this._isFiltering = false;
      this._activeIdx = -1;
      this._options = [];
      this._buildDOM();
    }

    set hass(v) {
      this._hass = v;
      if (this._isOpen) this._renderOptions();
    }
    get hass() {
      return this._hass;
    }

    set value(v) {
      this._value = v === null || v === undefined ? "" : String(v);
      this._syncInput();
    }
    get value() {
      return this._value;
    }

    set label(v) {
      this._label = v ? String(v) : "";
      this._syncMeta();
    }
    get label() {
      return this._label;
    }

    set placeholder(v) {
      this._placeholder = v ? String(v) : "Search or select entity...";
      this._syncMeta();
    }
    get placeholder() {
      return this._placeholder;
    }

    set helper(v) {
      this._helper = v ? String(v) : "";
      this._syncMeta();
    }
    get helper() {
      return this._helper;
    }

    set disabled(v) {
      this._disabled = Boolean(v);
      this._syncMeta();
    }
    get disabled() {
      return this._disabled;
    }

    set required(v) {
      this._required = Boolean(v);
    }
    get required() {
      return this._required;
    }

    set allowCustomEntity(v) {
      this._allowCustomEntity = v !== false;
    }
    get allowCustomEntity() {
      return this._allowCustomEntity;
    }

    set includeDomains(v) {
      this._includeDomains = Array.isArray(v) ? v : v ? [String(v)] : null;
      if (this._isOpen) this._renderOptions();
    }
    get includeDomains() {
      return this._includeDomains;
    }

    set excludeDomains(v) {
      this._excludeDomains = Array.isArray(v) ? v : v ? [String(v)] : null;
      if (this._isOpen) this._renderOptions();
    }
    get excludeDomains() {
      return this._excludeDomains;
    }

    set includeDeviceClasses(v) {
      this._includeDeviceClasses = Array.isArray(v) ? v : v ? [String(v)] : null;
      if (this._isOpen) this._renderOptions();
    }
    get includeDeviceClasses() {
      return this._includeDeviceClasses;
    }

    set entityFilter(fn) {
      this._entityFilter = typeof fn === "function" ? fn : null;
      if (this._isOpen) this._renderOptions();
    }
    get entityFilter() {
      return this._entityFilter;
    }

    _buildDOM() {
      this.shadowRoot.innerHTML = `
        <style>${SANDBOX_COMBO_STYLES}</style>
        <label class="sbx-picker-label" hidden></label>
        <div class="sbx-combo">
          <div class="sbx-combo-wrap">
            <input
              type="text"
              role="combobox"
              autocomplete="off"
              spellcheck="false"
              aria-autocomplete="list"
              aria-expanded="false"
              aria-label="Entity"
            />
            <div class="sbx-combo-actions">
              <button type="button" class="sbx-combo-btn" data-role="clear" aria-label="Clear entity" tabindex="-1" hidden>&times;</button>
              <button type="button" class="sbx-combo-btn" data-role="toggle" aria-label="Toggle entity list" tabindex="-1">&#9662;</button>
            </div>
          </div>
          <div class="sbx-combo-menu" role="listbox" data-open="false"></div>
        </div>
        <div class="sbx-helper" hidden></div>
      `;

      this._labelEl = this.shadowRoot.querySelector(".sbx-picker-label");
      this._inputEl = this.shadowRoot.querySelector("input");
      this._clearBtn = this.shadowRoot.querySelector('[data-role="clear"]');
      this._toggleBtn = this.shadowRoot.querySelector('[data-role="toggle"]');
      this._menuEl = this.shadowRoot.querySelector(".sbx-combo-menu");
      this._helperEl = this.shadowRoot.querySelector(".sbx-helper");

      this._syncMeta();
      this._syncInput();

      this._inputEl.addEventListener("focus", () => {
        if (!this._disabled) this._openMenu(false);
      });
      this._inputEl.addEventListener("click", () => {
        if (!this._disabled && !this._isOpen) this._openMenu(false);
      });
      this._inputEl.addEventListener("input", () => {
        const trimmed = this._inputEl.value.trim();
        this._clearBtn.hidden = !trimmed || this._disabled;
        this._activeIdx = 0;
        this._openMenu(true);
        if (trimmed === "") {
          this._commit("");
        } else if (this._hass?.states?.[trimmed]) {
          this._commit(trimmed, false);
        }
      });
      this._inputEl.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          if (!this._isOpen) this._openMenu(this._isFiltering);
          if (this._options.length > 0) {
            this._activeIdx = (this._activeIdx + 1) % this._options.length;
            this._renderOptions();
            this._menuEl.querySelector(`[data-opt-idx="${this._activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
          }
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          if (!this._isOpen) this._openMenu(this._isFiltering);
          if (this._options.length > 0) {
            this._activeIdx = this._activeIdx <= 0 ? this._options.length - 1 : this._activeIdx - 1;
            this._renderOptions();
            this._menuEl.querySelector(`[data-opt-idx="${this._activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
          }
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          if (this._isOpen && this._activeIdx >= 0 && this._options[this._activeIdx]) {
            this._commit(this._options[this._activeIdx].entityId);
          } else if (this._allowCustomEntity) {
            this._commit(this._inputEl.value.trim());
          }
        } else if (ev.key === "Escape" && this._isOpen) {
          ev.preventDefault();
          ev.stopPropagation();
          this._isFiltering = false;
          this._syncInput();
          this._closeMenu();
        }
      });
      this._inputEl.addEventListener("blur", () => {
        const trimmed = this._inputEl.value.trim();
        const validCustom =
          trimmed === "" ||
          Boolean(this._hass?.states?.[trimmed]) ||
          (this._allowCustomEntity && /^[a-z0-9_]+\.[a-z0-9_]+$/i.test(trimmed));
        this._isFiltering = false;
        this._closeMenu();
        if (trimmed !== this._value && validCustom) {
          this._commit(trimmed);
        } else {
          this._syncInput();
        }
      });

      this._clearBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
      this._clearBtn.addEventListener("click", () => {
        if (this._disabled) return;
        this._commit("");
        this._inputEl.focus();
        this._openMenu(false);
      });

      this._toggleBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
      this._toggleBtn.addEventListener("click", () => {
        if (this._disabled) return;
        if (this._isOpen) {
          this._closeMenu();
        } else {
          this._inputEl.focus();
          this._openMenu(false);
        }
      });
    }

    _syncMeta() {
      if (!this._inputEl) return;
      this._labelEl.textContent = this._label;
      this._labelEl.hidden = !this._label;
      this._inputEl.placeholder = this._placeholder;
      this._inputEl.ariaLabel = this._label || "Entity";
      this._inputEl.disabled = this._disabled;
      this._toggleBtn.disabled = this._disabled;
      this._helperEl.textContent = this._helper;
      this._helperEl.hidden = !this._helper;
      this._clearBtn.hidden = !this._value || this._disabled;
    }

    _syncInput() {
      if (!this._inputEl) return;
      if (this.shadowRoot.activeElement !== this._inputEl || !this._isFiltering) {
        this._inputEl.value = this._value;
      }
      this._clearBtn.hidden = !(this._inputEl.value || this._value) || this._disabled;
    }

    _getMatchingEntities() {
      const states = this._hass?.states || {};
      const incDom = this._includeDomains ? new Set(this._includeDomains.map((d) => String(d).toLowerCase())) : null;
      const excDom = this._excludeDomains ? new Set(this._excludeDomains.map((d) => String(d).toLowerCase())) : null;
      const incDc = this._includeDeviceClasses
        ? new Set(this._includeDeviceClasses.map((d) => String(d).toLowerCase()))
        : null;
      const needle = this._isFiltering ? this._inputEl.value.trim().toLowerCase() : "";

      const list = [];
      for (const [entityId, st] of Object.entries(states)) {
        if (!entityId || !st) continue;
        const domain = entityId.split(".")[0].toLowerCase();
        if (incDom && !incDom.has(domain)) continue;
        if (excDom && excDom.has(domain)) continue;
        const dc = String(st.attributes?.device_class || "").toLowerCase();
        if (incDc && !incDc.has(dc)) continue;
        if (this._entityFilter && !this._entityFilter(st)) continue;

        const friendly =
          st.attributes?.friendly_name ||
          entityId
            .split(".")[1]
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
        const badge = formatSandboxEntityPreview(this._hass, st);
        const unit = st.attributes?.unit_of_measurement || st.attributes?.temperature_unit || "";

        if (needle) {
          const hay = `${entityId} ${friendly} ${domain} ${dc} ${unit} ${badge}`.toLowerCase();
          if (!hay.includes(needle)) continue;
        }

        list.push({
          entityId,
          friendly,
          icon: inferSandboxEntityIcon(entityId, st),
          badge,
        });
      }

      list.sort((a, b) => a.friendly.localeCompare(b.friendly));
      return list;
    }

    _renderOptions() {
      this._options = this._getMatchingEntities();
      if (this._activeIdx >= this._options.length) {
        this._activeIdx = this._options.length - 1;
      }
      if (this._options.length === 0) {
        this._menuEl.innerHTML = `<div class="sbx-combo-empty">No matching entities — press Enter to use custom ID.</div>`;
        return;
      }
      this._menuEl.innerHTML = this._options
        .map(
          (opt, idx) => `
            <div
              class="sbx-combo-opt"
              role="option"
              data-opt-idx="${idx}"
              data-entity-option="${escapeSandboxHtml(opt.entityId)}"
              data-active="${idx === this._activeIdx}"
              data-selected="${opt.entityId === this._value}"
              aria-selected="${opt.entityId === this._value}"
            >
              <div class="sbx-combo-opt-left">
                <span class="sbx-combo-opt-icon">${renderSandboxMdiSvg(opt.icon)}</span>
                <div class="sbx-combo-opt-text">
                  <span class="sbx-combo-opt-title">${escapeSandboxHtml(opt.friendly)}</span>
                  <span class="sbx-combo-opt-sub">${escapeSandboxHtml(opt.entityId)}</span>
                </div>
              </div>
              ${opt.badge ? `<span class="sbx-combo-opt-badge">${escapeSandboxHtml(opt.badge)}</span>` : ""}
            </div>
          `
        )
        .join("");

      for (const optEl of this._menuEl.querySelectorAll(".sbx-combo-opt")) {
        const selectOpt = (ev) => {
          ev.preventDefault();
          const chosen = this._options[Number(optEl.dataset.optIdx)];
          if (chosen) this._commit(chosen.entityId);
        };
        optEl.addEventListener("mousedown", selectOpt);
        optEl.addEventListener("click", selectOpt);
      }
    }

    _openMenu(filtering) {
      this._isOpen = true;
      this._isFiltering = Boolean(filtering);
      this._menuEl.dataset.open = "true";
      this._inputEl.setAttribute("aria-expanded", "true");
      this._renderOptions();
    }

    _closeMenu() {
      this._isOpen = false;
      this._activeIdx = -1;
      this._menuEl.dataset.open = "false";
      this._inputEl.setAttribute("aria-expanded", "false");
    }

    _commit(nextVal, shouldClose = true) {
      const clean = String(nextVal ?? "").trim();
      const changed = clean !== this._value;
      this._value = clean;
      if (shouldClose) {
        this._isFiltering = false;
        this._syncInput();
        this._closeMenu();
      } else {
        this._clearBtn.hidden = !clean || this._disabled;
      }
      if (changed) {
        this.dispatchEvent(
          new CustomEvent("value-changed", {
            detail: { value: clean },
            bubbles: true,
            composed: true,
          })
        );
      }
    }
  }
  customElements.define("ha-entity-picker", ForgeSandboxHaEntityPicker);
}

if (!customElements.get("ha-icon-picker")) {
  class ForgeSandboxHaIconPicker extends HTMLElement {
    static get isForgeSandboxShim() {
      return true;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._hass = null;
      this._value = "";
      this._label = "";
      this._placeholder = "mdi:gauge";
      this._disabled = false;
      this._isOpen = false;
      this._isFiltering = false;
      this._activeIdx = -1;
      this._options = [];
      this._buildDOM();
    }

    set hass(v) {
      this._hass = v;
    }
    get hass() {
      return this._hass;
    }

    set value(v) {
      this._value = v === null || v === undefined ? "" : String(v);
      this._syncInput();
    }
    get value() {
      return this._value;
    }

    set label(v) {
      this._label = v ? String(v) : "";
      this._syncMeta();
    }
    get label() {
      return this._label;
    }

    set placeholder(v) {
      this._placeholder = v ? String(v) : "mdi:gauge";
      this._syncMeta();
    }
    get placeholder() {
      return this._placeholder;
    }

    set disabled(v) {
      this._disabled = Boolean(v);
      this._syncMeta();
    }
    get disabled() {
      return this._disabled;
    }

    _buildDOM() {
      this.shadowRoot.innerHTML = `
        <style>${SANDBOX_COMBO_STYLES}</style>
        <label class="sbx-picker-label" hidden></label>
        <div class="sbx-combo">
          <div class="sbx-combo-wrap">
            <input
              type="text"
              role="combobox"
              autocomplete="off"
              spellcheck="false"
              aria-autocomplete="list"
              aria-expanded="false"
              aria-label="Icon"
            />
            <div class="sbx-combo-actions">
              <button type="button" class="sbx-combo-btn" data-role="clear" aria-label="Clear icon" tabindex="-1" hidden>&times;</button>
              <button type="button" class="sbx-combo-btn" data-role="toggle" aria-label="Toggle icon list" tabindex="-1">&#9662;</button>
            </div>
          </div>
          <div class="sbx-combo-menu" role="listbox" data-open="false"></div>
        </div>
      `;

      this._labelEl = this.shadowRoot.querySelector(".sbx-picker-label");
      this._inputEl = this.shadowRoot.querySelector("input");
      this._clearBtn = this.shadowRoot.querySelector('[data-role="clear"]');
      this._toggleBtn = this.shadowRoot.querySelector('[data-role="toggle"]');
      this._menuEl = this.shadowRoot.querySelector(".sbx-combo-menu");

      this._syncMeta();
      this._syncInput();

      this._inputEl.addEventListener("focus", () => {
        if (!this._disabled) this._openMenu(false);
      });
      this._inputEl.addEventListener("click", () => {
        if (!this._disabled && !this._isOpen) this._openMenu(false);
      });
      this._inputEl.addEventListener("input", () => {
        const trimmed = this._inputEl.value.trim();
        this._clearBtn.hidden = !trimmed || this._disabled;
        this._activeIdx = 0;
        this._openMenu(true);
        if (trimmed === "") {
          this._commit("");
        } else if (SANDBOX_MDI_PATHS[trimmed]) {
          this._commit(trimmed, false);
        }
      });
      this._inputEl.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          if (!this._isOpen) this._openMenu(this._isFiltering);
          if (this._options.length > 0) {
            this._activeIdx = (this._activeIdx + 1) % this._options.length;
            this._renderOptions();
          }
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          if (!this._isOpen) this._openMenu(this._isFiltering);
          if (this._options.length > 0) {
            this._activeIdx = this._activeIdx <= 0 ? this._options.length - 1 : this._activeIdx - 1;
            this._renderOptions();
          }
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          if (this._isOpen && this._activeIdx >= 0 && this._options[this._activeIdx]) {
            this._commit(this._options[this._activeIdx]);
          } else {
            this._commit(this._inputEl.value.trim());
          }
        } else if (ev.key === "Escape" && this._isOpen) {
          ev.preventDefault();
          ev.stopPropagation();
          this._isFiltering = false;
          this._syncInput();
          this._closeMenu();
        }
      });
      this._inputEl.addEventListener("blur", () => {
        const trimmed = this._inputEl.value.trim();
        const valid = trimmed === "" || /^mdi:[a-z0-9-]+$/i.test(trimmed);
        this._isFiltering = false;
        this._closeMenu();
        if (trimmed !== this._value && valid) {
          this._commit(trimmed);
        } else {
          this._syncInput();
        }
      });

      this._clearBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
      this._clearBtn.addEventListener("click", () => {
        if (this._disabled) return;
        this._commit("");
        this._inputEl.focus();
        this._openMenu(false);
      });

      this._toggleBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
      this._toggleBtn.addEventListener("click", () => {
        if (this._disabled) return;
        if (this._isOpen) this._closeMenu();
        else {
          this._inputEl.focus();
          this._openMenu(false);
        }
      });
    }

    _syncMeta() {
      if (!this._inputEl) return;
      this._labelEl.textContent = this._label;
      this._labelEl.hidden = !this._label;
      this._inputEl.placeholder = this._placeholder;
      this._inputEl.ariaLabel = this._label || "Icon";
      this._inputEl.disabled = this._disabled;
      this._toggleBtn.disabled = this._disabled;
      this._clearBtn.hidden = !this._value || this._disabled;
    }

    _syncInput() {
      if (!this._inputEl) return;
      if (this.shadowRoot.activeElement !== this._inputEl || !this._isFiltering) {
        this._inputEl.value = this._value;
      }
      this._clearBtn.hidden = !(this._inputEl.value || this._value) || this._disabled;
    }

    _renderOptions() {
      const needle = this._isFiltering ? this._inputEl.value.trim().toLowerCase() : "";
      this._options = Object.keys(SANDBOX_MDI_PATHS).filter(
        (iconId) => !needle || iconId.toLowerCase().includes(needle)
      );
      if (this._activeIdx >= this._options.length) {
        this._activeIdx = this._options.length - 1;
      }
      if (this._options.length === 0) {
        this._menuEl.innerHTML = `<div class="sbx-combo-empty">No matching built-in icons — press Enter to use custom mdi:* name.</div>`;
        return;
      }
      this._menuEl.innerHTML = this._options
        .map(
          (iconId, idx) => `
            <div
              class="sbx-combo-opt"
              role="option"
              data-opt-idx="${idx}"
              data-icon-option="${escapeSandboxHtml(iconId)}"
              data-active="${idx === this._activeIdx}"
              data-selected="${iconId === this._value}"
              aria-selected="${iconId === this._value}"
            >
              <div class="sbx-combo-opt-left">
                <span class="sbx-combo-opt-icon">${renderSandboxMdiSvg(iconId)}</span>
                <div class="sbx-combo-opt-text">
                  <span class="sbx-combo-opt-title">${escapeSandboxHtml(iconId)}</span>
                </div>
              </div>
            </div>
          `
        )
        .join("");

      for (const optEl of this._menuEl.querySelectorAll(".sbx-combo-opt")) {
        const selectOpt = (ev) => {
          ev.preventDefault();
          const chosen = this._options[Number(optEl.dataset.optIdx)];
          if (chosen) this._commit(chosen);
        };
        optEl.addEventListener("mousedown", selectOpt);
        optEl.addEventListener("click", selectOpt);
      }
    }

    _openMenu(filtering) {
      this._isOpen = true;
      this._isFiltering = Boolean(filtering);
      this._menuEl.dataset.open = "true";
      this._inputEl.setAttribute("aria-expanded", "true");
      this._renderOptions();
    }

    _closeMenu() {
      this._isOpen = false;
      this._activeIdx = -1;
      this._menuEl.dataset.open = "false";
      this._inputEl.setAttribute("aria-expanded", "false");
    }

    _commit(nextVal, shouldClose = true) {
      const clean = String(nextVal ?? "").trim();
      const changed = clean !== this._value;
      this._value = clean;
      if (shouldClose) {
        this._isFiltering = false;
        this._syncInput();
        this._closeMenu();
      } else {
        this._clearBtn.hidden = !clean || this._disabled;
      }
      if (changed) {
        this.dispatchEvent(
          new CustomEvent("value-changed", {
            detail: { value: clean },
            bubbles: true,
            composed: true,
          })
        );
      }
    }
  }
  customElements.define("ha-icon-picker", ForgeSandboxHaIconPicker);
}

if (!customElements.get("ha-selector")) {
  class ForgeSandboxHaSelector extends HTMLElement {
    static get isForgeSandboxShim() {
      return true;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._hass = null;
      this._selector = null;
      this._value = undefined;
      this._label = "";
      this._helper = "";
      this._disabled = false;
      this._required = false;
      this._innerEl = null;
      this._renderedKindSig = "";
    }

    set hass(v) {
      this._hass = v;
      if (this._innerEl && "hass" in this._innerEl) {
        this._innerEl.hass = v;
      }
    }
    get hass() {
      return this._hass;
    }

    set selector(v) {
      this._selector = v && typeof v === "object" ? v : {};
      this._renderSelector();
    }
    get selector() {
      return this._selector;
    }

    set value(v) {
      this._value = v;
      this._syncValue();
    }
    get value() {
      return this._value;
    }

    set label(v) {
      this._label = v ? String(v) : "";
      this._syncProps();
    }
    get label() {
      return this._label;
    }

    set helper(v) {
      this._helper = v ? String(v) : "";
      this._syncProps();
    }
    get helper() {
      return this._helper;
    }

    set disabled(v) {
      this._disabled = Boolean(v);
      this._syncProps();
    }
    get disabled() {
      return this._disabled;
    }

    set required(v) {
      this._required = Boolean(v);
    }
    get required() {
      return this._required;
    }

    _emit(nextValue) {
      this._value = nextValue;
      this.dispatchEvent(
        new CustomEvent("value-changed", {
          detail: { value: nextValue },
          bubbles: true,
          composed: true,
        })
      );
    }

    _renderSelector() {
      const sel = this._selector || {};
      const kind = Object.keys(sel)[0] || "text";
      const spec = sel[kind] && typeof sel[kind] === "object" ? sel[kind] : {};
      const sig = `${kind}:${JSON.stringify(spec)}`;
      if (sig === this._renderedKindSig && this._innerEl) {
        this._syncProps();
        this._syncValue();
        return;
      }
      this._renderedKindSig = sig;
      this.shadowRoot.innerHTML = `<style>${SANDBOX_COMBO_STYLES}</style>`;
      this._innerEl = null;

      if (kind === "entity") {
        const picker = document.createElement("ha-entity-picker");
        const domFilter = spec.domain ?? spec.include_domains ?? spec.filter?.domain ?? null;
        const excFilter = spec.exclude_domains ?? null;
        const dcFilter = spec.device_class ?? spec.filter?.device_class ?? null;
        if (domFilter) picker.includeDomains = domFilter;
        if (excFilter) picker.excludeDomains = excFilter;
        if (dcFilter) picker.includeDeviceClasses = dcFilter;
        picker.hass = this._hass;
        picker.addEventListener("value-changed", (ev) => {
          ev.stopPropagation();
          this._emit(ev.detail?.value ?? "");
        });
        this._innerEl = picker;
        this.shadowRoot.appendChild(picker);
      } else if (kind === "icon") {
        const picker = document.createElement("ha-icon-picker");
        if (spec.placeholder) picker.placeholder = spec.placeholder;
        picker.hass = this._hass;
        picker.addEventListener("value-changed", (ev) => {
          ev.stopPropagation();
          this._emit(ev.detail?.value ?? "");
        });
        this._innerEl = picker;
        this.shadowRoot.appendChild(picker);
      } else if (kind === "boolean") {
        const wrap = document.createElement("label");
        wrap.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;cursor:pointer;";
        const span = document.createElement("span");
        span.dataset.role = "lbl";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.style.cssText = "width:17px;height:17px;accent-color:var(--primary-color,#03a9f4);";
        cb.addEventListener("change", () => this._emit(cb.checked));
        wrap.append(span, cb);
        this._innerEl = cb;
        this.shadowRoot.appendChild(wrap);
      } else if (kind === "number") {
        const lbl = document.createElement("label");
        lbl.className = "sbx-picker-label";
        const inp = document.createElement("input");
        inp.type = spec.mode === "slider" && spec.min !== undefined && spec.max !== undefined ? "range" : "number";
        if (spec.min !== undefined) inp.min = String(spec.min);
        if (spec.max !== undefined) inp.max = String(spec.max);
        if (spec.step !== undefined) inp.step = String(spec.step);
        inp.addEventListener("input", () => {
          const n = Number(inp.value);
          if (Number.isFinite(n)) this._emit(n);
        });
        this._innerEl = inp;
        this.shadowRoot.append(lbl, inp);
      } else if (kind === "select") {
        const lbl = document.createElement("label");
        lbl.className = "sbx-picker-label";
        const selEl = document.createElement("select");
        for (const opt of spec.options || []) {
          const o = document.createElement("option");
          if (opt && typeof opt === "object") {
            o.value = String(opt.value ?? "");
            o.textContent = String(opt.label ?? opt.value ?? "");
          } else {
            o.value = String(opt);
            o.textContent = String(opt);
          }
          selEl.appendChild(o);
        }
        selEl.addEventListener("change", () => this._emit(selEl.value));
        this._innerEl = selEl;
        this.shadowRoot.append(lbl, selEl);
      } else if (kind === "color_rgb") {
        const lbl = document.createElement("label");
        lbl.className = "sbx-picker-label";
        const inp = document.createElement("input");
        inp.type = "color";
        inp.style.cssText = "width:44px;height:30px;padding:0;border-radius:6px;";
        inp.addEventListener("input", () => {
          const hex = inp.value.replace(/^#/, "");
          const rgb = [
            parseInt(hex.slice(0, 2), 16) || 0,
            parseInt(hex.slice(2, 4), 16) || 0,
            parseInt(hex.slice(4, 6), 16) || 0,
          ];
          this._emit(rgb);
        });
        this._innerEl = inp;
        this.shadowRoot.append(lbl, inp);
      } else {
        const lbl = document.createElement("label");
        lbl.className = "sbx-picker-label";
        const inp = spec.multiline ? document.createElement("textarea") : document.createElement("input");
        if (!spec.multiline) inp.type = spec.type || "text";
        inp.addEventListener("input", () => this._emit(inp.value));
        this._innerEl = inp;
        this.shadowRoot.append(lbl, inp);
      }

      this._syncProps();
      this._syncValue();
    }

    _syncProps() {
      if (!this._innerEl) return;
      if (this._innerEl.tagName === "HA-ENTITY-PICKER" || this._innerEl.tagName === "HA-ICON-PICKER") {
        this._innerEl.label = this._label;
        this._innerEl.disabled = this._disabled;
        if ("helper" in this._innerEl) this._innerEl.helper = this._helper;
        return;
      }
      const inlineLbl = this.shadowRoot.querySelector('[data-role="lbl"]');
      if (inlineLbl) inlineLbl.textContent = this._label;
      const blockLbl = this.shadowRoot.querySelector(".sbx-picker-label");
      if (blockLbl) {
        blockLbl.textContent = this._label;
        blockLbl.hidden = !this._label;
      }
      this._innerEl.disabled = this._disabled;
      this._innerEl.ariaLabel = this._label || "Selector";
    }

    _syncValue() {
      if (!this._innerEl) return;
      if (this._innerEl.tagName === "HA-ENTITY-PICKER" || this._innerEl.tagName === "HA-ICON-PICKER") {
        this._innerEl.value = this._value ?? "";
      } else if (this._innerEl.type === "checkbox") {
        this._innerEl.checked = Boolean(this._value);
      } else if (this._innerEl.type === "color" && Array.isArray(this._value)) {
        const [r = 3, g = 169, b = 244] = this._value;
        this._innerEl.value = `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Number(n) || 0)).toString(16).padStart(2, "0")).join("")}`;
      } else if (this.shadowRoot.activeElement !== this._innerEl) {
        this._innerEl.value = this._value === null || this._value === undefined ? "" : String(this._value);
      }
    }
  }
  customElements.define("ha-selector", ForgeSandboxHaSelector);
}

if (typeof window.loadCardHelpers !== "function") {
  window.loadCardHelpers = async () => ({
    createCardElement(cardConfig) {
      const rawType = String(cardConfig?.type || "");
      const tag = rawType.startsWith("custom:") ? rawType.slice(7) : `hui-${rawType}-card`;
      const el = document.createElement(tag);
      if (typeof el.setConfig === "function") {
        el.setConfig(cardConfig);
      }
      return el;
    },
    showAlertDialog(_el, params) {
      console.info("[sandbox-dialog:alert]", params?.title || "", params?.text || "");
    },
    showConfirmationDialog(_el, params) {
      console.info("[sandbox-dialog:confirm]", params?.title || "", params?.text || "");
      return Promise.resolve(true);
    },
    computeCssColor(color) {
      const known = new Set([
        "primary", "accent", "red", "pink", "purple", "deep-purple", "indigo",
        "blue", "light-blue", "cyan", "teal", "green", "light-green", "lime",
        "yellow", "amber", "orange", "deep-orange", "brown", "grey", "blue-grey",
      ]);
      return known.has(String(color)) ? `var(--${color}-color)` : String(color || "");
    },
    computeCssVariableName(color) {
      return `--${String(color || "primary")}-color`;
    },
  });
}

/* -------------------------------------------------------------------------- */
/* 2. Seed 5 Fake Entity Domains & Registry Context                           */
/* -------------------------------------------------------------------------- */

const USERS = {
  admin: {
    id: "sbx_user_admin_01",
    name: "Alex (Admin)",
    is_owner: true,
    is_admin: true,
    credentials: [{ auth_provider_type: "homeassistant", auth_provider_id: null }],
    mfa_modules: [],
  },
  member: {
    id: "sbx_user_member_02",
    name: "Sam (Household Member)",
    is_owner: false,
    is_admin: false,
    credentials: [{ auth_provider_type: "homeassistant", auth_provider_id: null }],
    mfa_modules: [],
  },
  guest: {
    id: "sbx_user_member_03",
    name: "Taylor (Household Member)",
    is_owner: false,
    is_admin: false,
    credentials: [{ auth_provider_type: "homeassistant", auth_provider_id: null }],
    mfa_modules: [],
  },
};

function buildDefaultFakeStates(extraEntities = {}) {
  const ts = nowIso();
  const makeState = (entity_id, state, attributes) => ({
    entity_id,
    state: String(state),
    attributes: { ...attributes },
    last_changed: ts,
    last_updated: ts,
    context: { id: `sbx_${Math.random().toString(36).slice(2, 10)}`, parent_id: null, user_id: null },
  });

  const base = {
    "light.living_room": makeState("light.living_room", "on", {
      friendly_name: "Living Room Light",
      icon: "mdi:ceiling-light",
      supported_color_modes: ["hs", "brightness"],
      color_mode: "hs",
      brightness: 196,
      hs_color: [199, 78],
      rgb_color: [56, 189, 248],
      supported_features: 32,
    }),
    "weather.home": makeState("weather.home", "partlycloudy", {
      friendly_name: "Home Weather",
      temperature: 21.5,
      temperature_unit: "°C",
      humidity: 54,
      pressure: 1015,
      pressure_unit: "hPa",
      wind_speed: 14.2,
      wind_speed_unit: "km/h",
      wind_bearing: 235,
      visibility: 16,
      visibility_unit: "km",
      supported_features: 3,
    }),
    "sun.sun": makeState("sun.sun", "above_horizon", {
      friendly_name: "Sun",
      elevation: 41.8,
      azimuth: 196.4,
      rising: false,
      next_dawn: new Date(Date.now() + 14 * 3600 * 1000).toISOString(),
      next_setting: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
    }),
    "sensor.energy_usage": makeState("sensor.energy_usage", "1.84", {
      friendly_name: "Home Power Load",
      unit_of_measurement: "kW",
      device_class: "power",
      state_class: "measurement",
      icon: "mdi:flash",
    }),
    "binary_sensor.motion_occupancy": makeState("binary_sensor.motion_occupancy", "on", {
      friendly_name: "Living Room Occupancy",
      device_class: "occupancy",
      icon: "mdi:motion-sensor",
    }),
    "climate.living_room": makeState("climate.living_room", "heat_cool", {
      friendly_name: "Living Room Thermostat",
      hvac_modes: ["off", "heat", "cool", "heat_cool"],
      hvac_action: "idle",
      current_temperature: 21.4,
      temperature: 22.0,
      target_temp_low: 20.0,
      target_temp_high: 23.5,
      min_temp: 15,
      max_temp: 30,
      target_temp_step: 0.5,
      unit_of_measurement: "°C",
      supported_features: 3,
    }),
    "media_player.lounge_speaker": makeState("media_player.lounge_speaker", "playing", {
      friendly_name: "Lounge Speaker",
      volume_level: 0.48,
      is_volume_muted: false,
      media_content_type: "music",
      media_title: "Solaris Drift",
      media_artist: "Open Home Ensemble",
      media_duration: 248,
      media_position: 84,
      icon: "mdi:speaker-wireless",
      supported_features: 152463,
    }),
  };

  for (const [entityId, rawSpec] of Object.entries(extraEntities || {})) {
    if (!entityId || !entityId.includes(".") || base[entityId]) continue;
    const domain = entityId.split(".")[0];
    if (rawSpec && typeof rawSpec === "object" && rawSpec.state !== undefined) {
      base[entityId] = makeState(entityId, rawSpec.state, {
        friendly_name:
          rawSpec.attributes?.friendly_name ||
          entityId.split(".")[1].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        ...(rawSpec.attributes || {}),
      });
    } else if (domain === "weather") {
      base[entityId] = makeState(entityId, "sunny", { ...base["weather.home"].attributes, friendly_name: entityId });
    } else if (domain === "light") {
      base[entityId] = makeState(entityId, "on", { ...base["light.living_room"].attributes, friendly_name: entityId });
    } else if (domain === "climate") {
      base[entityId] = makeState(entityId, "heat", { ...base["climate.living_room"].attributes, friendly_name: entityId });
    } else if (domain === "media_player") {
      base[entityId] = makeState(entityId, "paused", { ...base["media_player.lounge_speaker"].attributes, friendly_name: entityId });
    } else if (domain === "binary_sensor" || domain === "switch") {
      base[entityId] = makeState(entityId, "on", { friendly_name: entityId });
    } else {
      base[entityId] = makeState(entityId, "42", { friendly_name: entityId, unit_of_measurement: "%" });
    }
  }

  return base;
}

function buildForecastEntries(weatherStateObj) {
  const baseTemp = Number(weatherStateObj?.attributes?.temperature ?? 21);
  const condCycle = ["sunny", "partlycloudy", "cloudy", "rainy", "partlycloudy", "sunny"];
  const startCond = String(weatherStateObj?.state || "partlycloudy");
  return Array.from({ length: 6 }, (_, idx) => ({
    datetime: new Date(Date.now() + (idx + 1) * 3 * 3600 * 1000).toISOString(),
    condition: idx === 0 ? startCond : condCycle[idx % condCycle.length],
    temperature: Number((baseTemp + Math.sin(idx) * 2.4).toFixed(1)),
    templow: Number((baseTemp - 4.2 + Math.cos(idx) * 1.2).toFixed(1)),
    precipitation_probability: condCycle[idx % condCycle.length].includes("rain") ? 65 : 10,
    wind_speed: Number((Number(weatherStateObj?.attributes?.wind_speed ?? 12) + idx * 1.1).toFixed(1)),
  }));
}

function createPlaceholderImageDataUri(label = "Media") {
  const safe = String(label).replace(/[<>&"]/g, "").slice(0, 22);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180" viewBox="0 0 240 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="240" height="180" rx="16" fill="url(#g)"/><circle cx="72" cy="64" r="18" fill="#38bdf8" opacity="0.5"/><path d="M24 148l56-48 42 34 36-26 58 40H24z" fill="#e0f2fe" opacity="0.28"/><text x="120" y="102" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="14" font-weight="700">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/* -------------------------------------------------------------------------- */
/* 3. Fake Python Custom Integration Store, WS, Service & Media Runtime       */
/* -------------------------------------------------------------------------- */

class FakePythonIntegrationBackend {
  constructor(config, onLog) {
    this.config = config;
    this.domain = config.domain || "";
    this.slug = config.slug || "";
    this.onLog = onLog;
    this.storageSessionKey = `forge_sbx_store_${this.domain || this.slug}`;
    this.mediaMap = new Map();
    this.subscribers = new Set();
    this.processedOps = [];
    this.state = this._loadOrSeedState();
  }

  _normalizeSeedUserIds(node) {
    const knownUserIds = new Set(Object.values(USERS).map((u) => u.id));
    const remap = (val) => {
      if (!val || typeof val !== "object") return val;
      if (Array.isArray(val)) {
        for (const item of val) remap(item);
        return val;
      }
      if (typeof val.owner_id === "string" && val.owner_id && !knownUserIds.has(val.owner_id)) {
        val.owner_id = USERS.admin.id;
        if ("owner_name" in val) val.owner_name = USERS.admin.name;
      }
      if (typeof val.user_id === "string" && val.user_id && !knownUserIds.has(val.user_id)) {
        val.user_id = USERS.admin.id;
        if ("user_name" in val) val.user_name = USERS.admin.name;
      }
      if (Array.isArray(val.shared_user_ids)) {
        val.shared_user_ids = val.shared_user_ids.filter((id) => knownUserIds.has(id));
      }
      for (const child of Object.values(val)) {
        if (child && typeof child === "object") remap(child);
      }
      return val;
    };
    return remap(node);
  }

  _buildDefaultIntegrationSeed() {
    const seeded = deepClone(this.config.initial_integration_state || null);
    if (seeded && typeof seeded === "object") {
      const normalized = this._normalizeSeedUserIds({
        ...seeded,
        revision: Number(seeded.revision || 1),
        global_settings: { admin_control_only: false, ...(seeded.global_settings || {}) },
        card_settings: { ...(seeded.card_settings || {}) },
      });
      return normalized;
    }
    return {
      revision: 1,
      global_settings: { admin_control_only: false },
      card_settings: {},
      records: {
        rec_demo_1: {
          id: "rec_demo_1",
          name: "Sample Household Item",
          title: "Sample Household Item",
          checked: false,
          completed: false,
          quantity: 1,
          category: "General",
          owner_id: USERS.admin.id,
          shared_user_ids: [USERS.member.id, USERS.guest.id],
          updated_at: Date.now(),
        },
      },
    };
  }

  _loadOrSeedState() {
    try {
      const raw = window.sessionStorage.getItem(this.storageSessionKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return this._normalizeSeedUserIds(parsed);
        }
      }
    } catch (_) {}
    return this._buildDefaultIntegrationSeed();
  }

  _persist() {
    try {
      window.sessionStorage.setItem(this.storageSessionKey, JSON.stringify(this.state));
    } catch (_) {}
  }

  reset() {
    try {
      window.sessionStorage.removeItem(this.storageSessionKey);
    } catch (_) {}
    this.mediaMap.clear();
    this.processedOps = [];
    this.state = this._buildDefaultIntegrationSeed();
    this._notifySubscribers();
  }

  resolveSignedMediaUrl(filenameOrUrl) {
    const raw = String(filenameOrUrl || "").split("?")[0];
    const fname = raw.split("/").pop() || "";
    if (!fname) return "";
    if (this.mediaMap.has(fname)) {
      return this.mediaMap.get(fname);
    }
    const placeholder = createPlaceholderImageDataUri(fname.slice(0, 8));
    this.mediaMap.set(fname, placeholder);
    return placeholder;
  }

  _signMediaInSnapshot(snapshot) {
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item);
        return;
      }
      if (typeof node.image_id === "string" && node.image_id) {
        node.image_url = this.resolveSignedMediaUrl(node.image_id);
      } else if (typeof node.image_url === "string" && node.image_url.includes(`/api/${this.domain}/image/`)) {
        node.image_url = this.resolveSignedMediaUrl(node.image_url);
      }
      if (node.image && typeof node.image === "object") {
        const imgId = node.image.image_id || node.image.url;
        if (imgId) {
          node.image.url = this.resolveSignedMediaUrl(imgId);
        }
      }
      for (const child of Object.values(node)) {
        if (child && typeof child === "object") visit(child);
      }
    };
    const out = deepClone(snapshot);
    visit(out);
    return out;
  }

  _userCanAccessEntry(user, entry) {
    if (!entry || typeof entry !== "object") return true;
    if (!entry.owner_id) return true;
    const uid = user?.id || "";
    if (!uid) return true;
    if (entry.owner_id === uid) return true;
    return Array.isArray(entry.shared_user_ids) && entry.shared_user_ids.includes(uid);
  }

  getStateForUser(user) {
    const snapshot = this._signMediaInSnapshot(this.state);
    if (user?.id && Array.isArray(snapshot.lists)) {
      snapshot.lists = snapshot.lists.filter((entry) => this._userCanAccessEntry(user, entry));
    }
    return snapshot;
  }

  subscribe(userGetter, callback) {
    const entry = { userGetter, callback };
    this.subscribers.add(entry);
    try {
      callback(this.getStateForUser(userGetter()));
    } catch (_) {}
    return () => {
      this.subscribers.delete(entry);
    };
  }

  _notifySubscribers() {
    for (const sub of Array.from(this.subscribers)) {
      try {
        sub.callback(this.getStateForUser(sub.userGetter()));
      } catch (_) {}
    }
  }

  async uploadImageFromFormData(formData) {
    const file = formData?.get?.("file");
    const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    const ext = file?.type === "image/jpeg" ? "jpg" : file?.type === "image/webp" ? "webp" : "png";
    const imageId = `${hex}.${ext}`;
    let dataUri = createPlaceholderImageDataUri(file?.name || "Uploaded");
    if (file && typeof FileReader !== "undefined") {
      dataUri = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || dataUri));
        reader.onerror = () => resolve(dataUri);
        reader.readAsDataURL(file);
      });
    }
    this.mediaMap.set(imageId, dataUri);
    this.onLog("HTTP POST", `/api/${this.domain}/image -> ${imageId} (signed data URI)`);
    return { image_id: imageId, url: dataUri };
  }

  _findPrimaryCollectionKey(payload = {}) {
    const excluded = new Set([
      "global_settings",
      "card_settings",
      "processed_ops",
      "schema_version",
      "revision",
      "updated_at",
      "history",
    ]);
    if (typeof payload.collection === "string" && this.state[payload.collection]) {
      return payload.collection;
    }
    if ((payload.store_id || payload.storeId || payload.list_id || payload.listId) && this.state.lists) {
      return "lists";
    }
    // Prefer arrays (e.g. lists, items, tasks) over empty fallback objects
    for (const [k, v] of Object.entries(this.state)) {
      if (excluded.has(k)) continue;
      if (Array.isArray(v)) return k;
    }
    for (const [k, v] of Object.entries(this.state)) {
      if (excluded.has(k)) continue;
      if (v && typeof v === "object" && Object.keys(v).length > 0) return k;
    }
    for (const [k, v] of Object.entries(this.state)) {
      if (excluded.has(k)) continue;
      if (v && typeof v === "object") return k;
    }
    this.state.records = this.state.records || {};
    return "records";
  }

  _cloneDefaultAislesFromSiblings() {
    if (Array.isArray(this.state.lists)) {
      for (const existing of this.state.lists) {
        if (Array.isArray(existing?.visible_aisles) && existing.visible_aisles.length > 0) {
          const defaults = existing.visible_aisles.filter((a) => a && a.is_default !== false);
          if (defaults.length > 0) return deepClone(defaults);
          return deepClone(existing.visible_aisles);
        }
      }
    }
    return [
      { id: "produce", name: "Produce", is_default: true },
      { id: "bakery", name: "Bakery", is_default: true },
      { id: "meat-seafood", name: "Meat & Seafood", is_default: true },
      { id: "deli", name: "Deli", is_default: true },
      { id: "dairy-eggs", name: "Dairy & Eggs", is_default: true },
      { id: "frozen", name: "Frozen", is_default: true },
      { id: "pantry", name: "Pantry", is_default: true },
      { id: "beverages", name: "Beverages", is_default: true },
      { id: "snacks", name: "Snacks", is_default: true },
      { id: "household", name: "Household", is_default: true },
      { id: "personal-care", name: "Personal Care", is_default: true },
      { id: "uncategorized", name: "Uncategorized", is_default: true },
    ];
  }

  _upsertHistoryEntry(storeObj, item, nowTs) {
    if (!Array.isArray(this.state.history)) return null;
    const cleanName = String(item?.name || "").trim();
    if (!cleanName) return null;
    const key = cleanName.toLowerCase().replace(/\s+/g, " ");
    let entry = this.state.history.find((h) => h && h.key === key);
    if (!entry) {
      entry = {
        key,
        name: cleanName,
        default_aisle_id: item.aisle_id || "uncategorized",
        store_aisle_overrides: {},
        last_description: String(item.description || ""),
        last_quantity: String(item.quantity || "1"),
        image: item.image ? deepClone(item.image) : null,
        last_used: nowTs,
        last_purchased: null,
        purchases: [],
      };
      this.state.history.push(entry);
    } else {
      entry.name = cleanName;
      if (item.aisle_id) {
        entry.default_aisle_id = item.aisle_id;
        if (storeObj?.id) {
          entry.store_aisle_overrides = entry.store_aisle_overrides || {};
          entry.store_aisle_overrides[storeObj.id] = item.aisle_id;
        }
      }
      if (item.description !== undefined) entry.last_description = String(item.description || "");
      if (item.quantity !== undefined) entry.last_quantity = String(item.quantity || "1");
      if (item.image !== undefined) entry.image = item.image ? deepClone(item.image) : null;
      entry.last_used = nowTs;
    }
    return entry;
  }

  _checkMutationPermission(user, lowerAct, payload) {
    const isAdmin = Boolean(user?.is_admin);
    if (isAdmin) return;
    const gs = this.state?.global_settings || {};
    const adminLocked = Boolean(gs.admin_control_only);
    const hasGranularLocks =
      "admin_lock_card_settings" in gs ||
      "admin_lock_global_history" in gs ||
      "admin_lock_inlist_history" in gs ||
      "admin_lock_list_creation" in gs;

    const throwUnauth = (msg = "You do not have permission for this action.") => {
      const err = new Error(msg);
      err.code = "unauthorized";
      throw err;
    };

    if (lowerAct === "update_global_settings" || lowerAct === "set_admin_lock") {
      throwUnauth();
    }
    if (!adminLocked) return;

    if (lowerAct === "update_card_settings") {
      if (!hasGranularLocks || gs.admin_lock_card_settings !== false) {
        throwUnauth("Card settings are locked to Home Assistant Administrators.");
      }
      return;
    }
    if (
      lowerAct === "create_store" ||
      lowerAct === "create_list" ||
      lowerAct === "add_store" ||
      lowerAct === "add_list"
    ) {
      if (gs.admin_lock_list_creation === true) {
        throwUnauth("Creating new lists is locked to Home Assistant Administrators.");
      }
      return;
    }
    if (lowerAct === "update_history" || lowerAct === "delete_history") {
      const isInList = String(payload?.source || "") === "inlist";
      if (isInList && gs.admin_lock_inlist_history === true) {
        throwUnauth("Deleting lookup history is locked to Home Assistant Administrators.");
      }
      if (!isInList && gs.admin_lock_global_history !== false) {
        throwUnauth("Managing household history is locked to Home Assistant Administrators.");
      }
    }
  }

  mutate(user, action, payload = {}, opId = null) {
    if (opId && this.processedOps.includes(opId)) {
      return {
        state: this.getStateForUser(user),
        meta: { deduplicated: true, op_id: opId, revision: this.state.revision || 1 },
      };
    }

    const act = String(action || "").trim();
    const lowerAct = act.toLowerCase();
    this._checkMutationPermission(user, lowerAct, payload);

    let extraMeta = {};

    if (lowerAct === "update_global_settings" || lowerAct === "set_admin_lock") {
      this.state.global_settings = {
        ...(this.state.global_settings || {}),
        ...deepClone(payload),
      };
    } else if (lowerAct === "update_card_settings") {
      const cardType = String(payload.card_type || this.slug || "card");
      const cardId = String(payload.card_id || "default");
      const slotKey = `${cardType}:${cardId}`;
      this.state.card_settings = this.state.card_settings || {};
      this.state.card_settings[slotKey] = {
        card_type: cardType,
        card_id: cardId,
        updated_at: Date.now(),
        settings: deepClone(payload.settings || {}),
        base_config: deepClone(payload.base_config || {}),
      };
    } else if (lowerAct === "upsert_record") {
      const id = String(payload.id || `rec_${Date.now().toString(36)}`);
      this.state.records = this.state.records || {};
      this.state.records[id] = { ...(this.state.records[id] || {}), ...deepClone(payload), id };
    } else if (lowerAct === "delete_record") {
      const id = String(payload.id || "");
      if (this.state.records && id) {
        delete this.state.records[id];
      }
    } else {
      extraMeta = this._applyGenericDomainAction(user, lowerAct, payload) || {};
    }

    this.state.revision = Number(this.state.revision || 1) + 1;
    this.state.updated_at = Date.now();
    if (opId) {
      this.processedOps.push(opId);
      if (this.processedOps.length > 256) this.processedOps.shift();
    }
    this._persist();
    const snapshot = this.getStateForUser(user);
    this._notifySubscribers();
    return { state: snapshot, meta: { revision: this.state.revision, ...extraMeta } };
  }

  _applyGenericDomainAction(user, lowerAct, payload) {
    // Intelligent generic reducer for custom integration domain collections (lists, stores, items, aisles, history, records)
    const nowTs = Date.now();
    const listContainer = this.state.lists;
    let targetListId = payload.store_id || payload.storeId || payload.list_id || payload.listId;

    // Support service-style `store` (name or id) lookup when `store_id` is omitted (e.g. `aisle_flow.add_item`)
    if (!targetListId && payload.store && Array.isArray(listContainer)) {
      const needle = String(payload.store).trim().toLowerCase();
      const matched = listContainer.find(
        (l) => l && (String(l.id || "").toLowerCase() === needle || String(l.name || "").toLowerCase().includes(needle))
      );
      if (matched) targetListId = matched.id;
    }

    // 1. Create list / store
    if (
      lowerAct === "create_store" ||
      lowerAct === "add_store" ||
      lowerAct === "create_list" ||
      lowerAct === "add_list" ||
      lowerAct.includes("create_list") ||
      lowerAct.includes("add_list") ||
      lowerAct.includes("create_store") ||
      lowerAct.includes("add_store")
    ) {
      const id = String(payload.id || payload.store_id || payload.list_id || `list_${nowTs.toString(36)}`);
      const newList = {
        id,
        name: String(payload.name || payload.title || "New List").trim() || "New List",
        icon: String(payload.icon || "mdi:cart-outline").trim() || "mdi:cart-outline",
        owner_id: user?.id || USERS.admin.id,
        owner_name: user?.name || USERS.admin.name,
        shared_user_ids: Array.isArray(payload.shared_user_ids) ? deepClone(payload.shared_user_ids) : [],
        visible_aisles: Array.isArray(payload.visible_aisles)
          ? deepClone(payload.visible_aisles)
          : this._cloneDefaultAislesFromSiblings(),
        hidden_aisles: Array.isArray(payload.hidden_aisles) ? deepClone(payload.hidden_aisles) : [],
        items: Array.isArray(payload.items) ? deepClone(payload.items) : [],
      };
      if (Array.isArray(this.state.lists)) {
        const existingIdx = this.state.lists.findIndex((l) => l && l.id === id);
        if (existingIdx >= 0) {
          this.state.lists[existingIdx] = { ...this.state.lists[existingIdx], ...newList };
        } else {
          this.state.lists.push(newList);
        }
      } else {
        this.state.lists = this.state.lists || [];
        if (Array.isArray(this.state.lists)) {
          this.state.lists.push(newList);
        } else {
          this.state.lists[id] = newList;
        }
      }
      return { store_id: id, list_id: id };
    }

    // 2. Global history mutations
    if (lowerAct === "delete_history" && Array.isArray(this.state.history)) {
      const key = String(payload.key || "").trim().toLowerCase();
      if (key) {
        this.state.history = this.state.history.filter((h) => h && h.key !== key);
      }
      return {};
    }
    if (lowerAct === "update_history" && Array.isArray(this.state.history)) {
      const key = String(payload.key || "").trim().toLowerCase();
      const entry = this.state.history.find((h) => h && h.key === key);
      if (entry) {
        if (payload.name !== undefined) {
          entry.name = String(payload.name).trim() || entry.name;
          entry.key = entry.name.toLowerCase().replace(/\s+/g, " ");
        }
        if (payload.default_aisle_id !== undefined) entry.default_aisle_id = String(payload.default_aisle_id);
        if (payload.last_description !== undefined) entry.last_description = String(payload.last_description);
        if (payload.last_quantity !== undefined) entry.last_quantity = String(payload.last_quantity);
        if (payload.image !== undefined) entry.image = payload.image ? deepClone(payload.image) : null;
      }
      return {};
    }

    // 3. Targeted list / store mutations
    if (listContainer && targetListId) {
      const listObj = Array.isArray(listContainer)
        ? listContainer.find((l) => l && l.id === targetListId)
        : listContainer[targetListId];

      if (listObj) {
        listObj.items = Array.isArray(listObj.items) ? listObj.items : [];

        if (
          lowerAct === "delete_store" ||
          lowerAct === "remove_store" ||
          lowerAct.includes("delete_list") ||
          lowerAct.includes("remove_list")
        ) {
          if (Array.isArray(listContainer)) {
            const idx = listContainer.indexOf(listObj);
            if (idx >= 0) listContainer.splice(idx, 1);
          } else {
            delete listContainer[targetListId];
          }
          return {};
        }

        if (lowerAct === "update_store_meta" || lowerAct === "rename_store" || lowerAct === "rename_list") {
          if (payload.name !== undefined) listObj.name = String(payload.name).trim() || listObj.name;
          if (payload.icon !== undefined) listObj.icon = String(payload.icon).trim() || listObj.icon;
          return {};
        }

        if (lowerAct === "set_store_sharing" || lowerAct === "share_list") {
          listObj.shared_user_ids = Array.isArray(listObj.shared_user_ids) ? listObj.shared_user_ids : [];
          if (Array.isArray(payload.shared_user_ids)) {
            listObj.shared_user_ids = Array.from(new Set(payload.shared_user_ids.map(String).filter(Boolean)));
          } else if (payload.target_user_id) {
            const targetUid = String(payload.target_user_id);
            if (payload.shared) {
              if (!listObj.shared_user_ids.includes(targetUid)) listObj.shared_user_ids.push(targetUid);
            } else {
              listObj.shared_user_ids = listObj.shared_user_ids.filter((id) => id !== targetUid);
            }
          }
          return {};
        }

        if (lowerAct === "leave_store" || lowerAct === "leave_list") {
          if (Array.isArray(listObj.shared_user_ids) && user?.id) {
            listObj.shared_user_ids = listObj.shared_user_ids.filter((id) => id !== user.id);
          }
          return {};
        }

        // Aisle management actions
        if (lowerAct === "add_aisle") {
          listObj.visible_aisles = Array.isArray(listObj.visible_aisles) ? listObj.visible_aisles : [];
          const newAisle = {
            id: String(payload.aisle_id || payload.id || `aisle_${nowTs.toString(36)}`),
            name: String(payload.name || "Custom Aisle").trim() || "Custom Aisle",
            is_default: false,
          };
          const uncatIdx = listObj.visible_aisles.findIndex((a) => a && a.id === "uncategorized");
          if (uncatIdx >= 0) {
            listObj.visible_aisles.splice(uncatIdx, 0, newAisle);
          } else {
            listObj.visible_aisles.push(newAisle);
          }
          return {};
        }
        if (lowerAct === "rename_aisle") {
          const aid = String(payload.aisle_id || payload.id || "");
          const target = [...(listObj.visible_aisles || []), ...(listObj.hidden_aisles || [])].find(
            (a) => a && a.id === aid
          );
          if (target && payload.name) target.name = String(payload.name).trim() || target.name;
          return {};
        }
        if (lowerAct === "reorder_aisles" && Array.isArray(payload.order) && Array.isArray(listObj.visible_aisles)) {
          const byId = new Map(listObj.visible_aisles.map((a) => [a.id, a]));
          const reordered = [];
          for (const aid of payload.order) {
            if (byId.has(aid)) {
              reordered.push(byId.get(aid));
              byId.delete(aid);
            }
          }
          for (const rest of byId.values()) reordered.push(rest);
          listObj.visible_aisles = reordered;
          return {};
        }
        if (lowerAct === "hide_aisle" && Array.isArray(listObj.visible_aisles)) {
          const aid = String(payload.aisle_id || "");
          const idx = listObj.visible_aisles.findIndex((a) => a && a.id === aid);
          if (idx >= 0) {
            const [aisle] = listObj.visible_aisles.splice(idx, 1);
            listObj.hidden_aisles = Array.isArray(listObj.hidden_aisles) ? listObj.hidden_aisles : [];
            listObj.hidden_aisles.push(aisle);
            for (const it of listObj.items) {
              if (it.aisle_id === aid) it.aisle_id = "uncategorized";
            }
          }
          return {};
        }
        if (lowerAct === "restore_aisle" && Array.isArray(listObj.hidden_aisles)) {
          const aid = String(payload.aisle_id || "");
          const idx = listObj.hidden_aisles.findIndex((a) => a && a.id === aid);
          if (idx >= 0) {
            const [aisle] = listObj.hidden_aisles.splice(idx, 1);
            listObj.visible_aisles = Array.isArray(listObj.visible_aisles) ? listObj.visible_aisles : [];
            const uncatIdx = listObj.visible_aisles.findIndex((a) => a && a.id === "uncategorized");
            if (uncatIdx >= 0) listObj.visible_aisles.splice(uncatIdx, 0, aisle);
            else listObj.visible_aisles.push(aisle);
          }
          return {};
        }
        if (lowerAct === "delete_aisle" && Array.isArray(listObj.hidden_aisles)) {
          const aid = String(payload.aisle_id || "");
          listObj.hidden_aisles = listObj.hidden_aisles.filter((a) => a && a.id !== aid);
          for (const it of listObj.items) {
            if (it.aisle_id === aid) it.aisle_id = "uncategorized";
          }
          return {};
        }

        // Checkout & Undo
        if (lowerAct.includes("checkout") && !lowerAct.includes("undo")) {
          const requestedIds = Array.isArray(payload.item_ids) ? new Set(payload.item_ids) : null;
          const checked = listObj.items.filter((it) =>
            requestedIds ? requestedIds.has(it.id) : Boolean(it.checked || it.completed)
          );
          const checkoutId = String(payload.checkout_id || `chk_${nowTs.toString(36)}`);
          const purchasedAt = Number(payload.purchased_at) || nowTs;
          this._lastCheckoutBackup = { listId: listObj.id, checkoutId, items: deepClone(checked) };
          const checkedSet = new Set(checked.map((it) => it.id));
          listObj.items = listObj.items.filter((it) => !checkedSet.has(it.id));

          for (const it of checked) {
            const hist = this._upsertHistoryEntry(listObj, it, purchasedAt);
            if (hist) {
              hist.purchases = Array.isArray(hist.purchases) ? hist.purchases : [];
              hist.purchases.push({
                checkout_id: checkoutId,
                ts: purchasedAt,
                store_id: listObj.id,
                store_name: listObj.name,
                quantity: String(it.quantity || "1"),
                user_id: user?.id || USERS.admin.id,
                user_name: user?.name || USERS.admin.name,
              });
              hist.last_purchased = purchasedAt;
            }
          }
          return { checkout_id: checkoutId, checked_out_count: checked.length };
        }

        if (lowerAct.includes("undo")) {
          const restoreItems = Array.isArray(payload.items)
            ? deepClone(payload.items)
            : this._lastCheckoutBackup?.listId === listObj.id
              ? deepClone(this._lastCheckoutBackup.items || [])
              : [];
          const existingIds = new Set(listObj.items.map((it) => it.id));
          for (const it of restoreItems) {
            if (it && !existingIds.has(it.id)) {
              listObj.items.push(it);
            }
          }
          const undoChkId = String(payload.checkout_id || this._lastCheckoutBackup?.checkoutId || "").trim();
          if (undoChkId && Array.isArray(this.state.history)) {
            for (const hist of this.state.history) {
              if (!Array.isArray(hist?.purchases)) continue;
              const nextP = hist.purchases.filter((p) => p && p.checkout_id !== undoChkId);
              if (nextP.length !== hist.purchases.length) {
                hist.purchases = nextP;
                hist.last_purchased = nextP.length > 0 ? nextP[nextP.length - 1].ts : null;
              }
            }
          }
          this._lastCheckoutBackup = null;
          return {};
        }

        // Item actions
        const itemId = payload.item_id || payload.itemId || payload.id;
        if ((lowerAct.includes("delete") || lowerAct.includes("remove")) && itemId) {
          listObj.items = listObj.items.filter((it) => it.id !== itemId);
          return {};
        }
        if ((lowerAct.includes("toggle") || lowerAct.includes("check")) && itemId) {
          const item = listObj.items.find((it) => it.id === itemId);
          if (item) {
            const next = payload.checked !== undefined ? Boolean(payload.checked) : !item.checked;
            item.checked = next;
            item.completed = next;
          }
          return {};
        }
        if (lowerAct === "add_item" || ((lowerAct.includes("add") || lowerAct.includes("create") || lowerAct.includes("upsert")) && !lowerAct.includes("list") && !lowerAct.includes("store"))) {
          const itemName = String(payload.name || payload.item || payload.title || payload.text || "New Item").trim();
          const nameKey = itemName.toLowerCase().replace(/\s+/g, " ");
          const existing =
            (itemId && listObj.items.find((it) => it.id === itemId)) ||
            listObj.items.find((it) => String(it.name || "").trim().toLowerCase().replace(/\s+/g, " ") === nameKey);
          if (existing) {
            existing.checked = false;
            existing.completed = false;
            if (payload.quantity !== undefined) existing.quantity = String(payload.quantity);
            if (payload.description !== undefined) existing.description = String(payload.description);
            if (payload.aisle_id || payload.aisle) existing.aisle_id = String(payload.aisle_id || payload.aisle);
            if (payload.image !== undefined) existing.image = payload.image ? deepClone(payload.image) : null;
            this._upsertHistoryEntry(listObj, existing, nowTs);
          } else {
            const newItem = {
              id: String(itemId || `item_${nowTs.toString(36)}`),
              name: itemName,
              description: String(payload.description || ""),
              quantity: String(payload.quantity ?? "1").trim() || "1",
              aisle_id: String(payload.aisle_id || payload.aisle || payload.dictionary_aisle_id || "uncategorized"),
              image: payload.image ? deepClone(payload.image) : null,
              checked: false,
            };
            listObj.items.push(newItem);
            this._upsertHistoryEntry(listObj, newItem, nowTs);
          }
          return {};
        }
        if (itemId) {
          const item = listObj.items.find((it) => it.id === itemId);
          if (item) {
            if (payload.name !== undefined) item.name = String(payload.name).trim() || item.name;
            if (payload.description !== undefined) item.description = String(payload.description);
            if (payload.quantity !== undefined) item.quantity = String(payload.quantity);
            if (payload.aisle_id !== undefined) item.aisle_id = String(payload.aisle_id);
            if (payload.image !== undefined) item.image = payload.image ? deepClone(payload.image) : null;
            if (payload.checked !== undefined) item.checked = Boolean(payload.checked);
            this._upsertHistoryEntry(listObj, item, nowTs);
            return {};
          }
        }
      }
    }

    // 4. Generic fallback for any other custom integration collection
    const colKey = this._findPrimaryCollectionKey(payload);
    const col = this.state[colKey];
    const recId = String(payload.id || payload.item_id || payload.record_id || `id_${nowTs.toString(36)}`);

    if (Array.isArray(col)) {
      const idx = col.findIndex((entry) => entry && entry.id === recId);
      if (lowerAct.includes("delete") || lowerAct.includes("remove")) {
        if (idx >= 0) col.splice(idx, 1);
      } else if (lowerAct.includes("toggle") && idx >= 0) {
        col[idx].checked = !col[idx].checked;
        col[idx].enabled = !col[idx].enabled;
      } else if (idx >= 0) {
        Object.assign(col[idx], deepClone(payload));
      } else {
        col.push({ id: recId, owner_id: user?.id, ...deepClone(payload) });
      }
    } else if (col && typeof col === "object") {
      if (lowerAct.includes("delete") || lowerAct.includes("remove")) {
        delete col[recId];
      } else if (lowerAct.includes("toggle") && col[recId]) {
        col[recId].checked = !col[recId].checked;
      } else {
        col[recId] = { ...(col[recId] || {}), id: recId, ...deepClone(payload) };
      }
    }
    return {};
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Main Sandbox Controller                                                 */
/* -------------------------------------------------------------------------- */

async function loadJsonConfig() {
  const resp = await fetch("./sandbox-config.json", { cache: "no-store" });
  if (!resp.ok) {
    throw new Error(`Failed loading ./sandbox-config.json (HTTP ${resp.status})`);
  }
  return await resp.json();
}

function prioritizeCandidatesForLocation(candidates) {
  const inRepoDocsDir = /\/docs\/(?:index\.html)?$/i.test(window.location.pathname || "");
  return [...candidates].sort((a, b) => {
    const aParent = String(a).startsWith("../");
    const bParent = String(b).startsWith("../");
    if (aParent === bParent) return 0;
    return inRepoDocsDir ? (aParent ? -1 : 1) : (aParent ? 1 : -1);
  });
}

async function importFirstAvailable(candidates) {
  let lastErr = null;
  for (const url of prioritizeCandidatesForLocation(candidates)) {
    try {
      await import(url);
      return url;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Unable to import module from candidates: ${candidates.join(", ")}`);
}

async function bootstrapSandbox() {
  const cfg = await loadJsonConfig();
  const isIntegration = cfg.target_type === "integration";
  const slug = cfg.slug;
  const domain = cfg.domain || slug.replace(/-/g, "_");

  const callLog = [];
  const logListEl = document.getElementById("sbx-log-list");
  const pushLog = (kind, detail) => {
    const entry = { ts: new Date().toLocaleTimeString(), kind, detail };
    callLog.unshift(entry);
    if (callLog.length > 60) callLog.pop();
    if (logListEl) {
      logListEl.innerHTML = callLog
        .slice(0, 30)
        .map(
          (item) =>
            `<div class="sbx-log-item"><strong>[${item.ts}] ${item.kind}:</strong> ${String(item.detail)
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")}</div>`
        )
        .join("");
    }
  };

  document.getElementById("sbx-clear-log-btn")?.addEventListener("click", () => {
    callLog.length = 0;
    if (logListEl) logListEl.innerHTML = "";
  });

  // Update header metadata
  document.title = `${cfg.card_title} — Interactive Home Assistant Sandbox`;
  const titleEl = document.getElementById("sbx-title");
  if (titleEl) titleEl.textContent = cfg.card_title;
  const verEl = document.getElementById("sbx-version-pill");
  if (verEl) verEl.textContent = `v${cfg.version}`;
  const modePill = document.getElementById("sbx-mode-pill");
  if (modePill) {
    modePill.dataset.kind = cfg.target_type;
    modePill.textContent = isIntegration ? `Integration (${domain})` : "Standalone Card";
  }
  const repoLink = document.getElementById("sbx-repo-link");
  if (repoLink && cfg.repo_url) {
    repoLink.href = cfg.repo_url;
  }

  if (isIntegration) {
    const iconBox = document.getElementById("sbx-brand-icon");
    if (iconBox) {
      const inRepoDocsDir = /\/docs\/(?:index\.html)?$/i.test(window.location.pathname || "");
      const primaryIcon = inRepoDocsDir
        ? `../custom_components/${domain}/brand/icon@2x.png`
        : "./brand/icon@2x.png";
      const fallbackIcon = inRepoDocsDir
        ? "./brand/icon@2x.png"
        : `../custom_components/${domain}/brand/icon@2x.png`;
      const img = new Image();
      img.alt = "";
      img.onload = () => {
        iconBox.textContent = "";
        iconBox.appendChild(img);
      };
      img.onerror = () => {
        if (!img.dataset.triedFallback) {
          img.dataset.triedFallback = "1";
          img.src = fallbackIcon;
        }
      };
      img.src = primaryIcon;
    }
    const userWrap = document.getElementById("sbx-user-switcher-wrap");
    if (userWrap) userWrap.hidden = false;
  }

  // Offline in-memory RESTless mock backend (zero live internet requests)
  class RestlessDemoBackend {
    constructor(logFn) {
      this.logFn = logFn || (() => {});
      this.subscribers = new Set();
      this.reset();
    }

    reset() {
      this.revision = 1;
      this.settings = { admin_control_only: false, allow_local_file_bodies: false };
      this.lastExecution = null;
      this.commands = [
        {
          subentry_id: "sub_notify_office",
          name: "Notify Office Webhook",
          slug: "notify_office",
          action: "rest_less.notify_office",
          enabled: true,
          method: "POST",
          url_display: "https://hooks.demo.local/v1/notify?target={{ target }}",
          auth_type: "bearer",
          auth_header_name: "Authorization",
          content_type: "application/json",
          verify_ssl: true,
          timeout: 10,
          create_button: true,
          button_entity_id: "button.rest_less_notify_office",
          sim_status: 200,
          diagnostics: {
            last_triggered: new Date(Date.now() - 120000).toISOString(),
            last_status_code: 200,
            last_duration_ms: 14,
            last_error: null,
            last_response_preview: '{"ok": true, "delivered": true}',
          },
        },
        {
          subentry_id: "sub_ping_gateway",
          name: "Ping Edge Gateway",
          slug: "ping_gateway",
          action: "rest_less.ping_gateway",
          enabled: true,
          method: "GET",
          url_display: "https://gateway.demo.local/health",
          auth_type: "none",
          auth_header_name: "X-API-Key",
          content_type: "application/json",
          verify_ssl: true,
          timeout: 5,
          create_button: true,
          button_entity_id: "button.rest_less_ping_gateway",
          sim_status: 200,
          diagnostics: {
            last_triggered: new Date(Date.now() - 45000).toISOString(),
            last_status_code: 200,
            last_duration_ms: 9,
            last_error: null,
            last_response_preview: '{"status": "healthy", "uptime_s": 86412}',
          },
        },
        {
          subentry_id: "sub_push_awtrix_script",
          name: "Push AWTRIX Script (@file)",
          slug: "push_awtrix_script",
          action: "rest_less.push_awtrix_script",
          enabled: true,
          method: "PUT",
          url_display: "http://awtrix.demo.local/api/rx",
          payload_template: "@awtrix/{{ script_name }}.ax",
          auth_type: "none",
          auth_header_name: "X-API-Key",
          content_type: "text/plain",
          verify_ssl: true,
          timeout: 10,
          create_button: true,
          button_entity_id: "button.rest_less_push_awtrix_script",
          sim_status: 200,
          diagnostics: {
            last_triggered: null,
            last_status_code: null,
            last_duration_ms: null,
            last_error: null,
            last_response_preview: null,
          },
        },
        {
          subentry_id: "sub_sync_inventory",
          name: "Sync Inventory API",
          slug: "sync_inventory",
          action: "rest_less.sync_inventory",
          enabled: true,
          method: "PUT",
          url_display: "https://api.demo.local/inventory/sync",
          auth_type: "api_key",
          auth_header_name: "X-API-Key",
          content_type: "application/json",
          verify_ssl: true,
          timeout: 15,
          create_button: true,
          button_entity_id: "button.rest_less_sync_inventory",
          sim_status: 429,
          diagnostics: {
            last_triggered: new Date(Date.now() - 300000).toISOString(),
            last_status_code: 429,
            last_duration_ms: 88,
            last_error: "HTTP 429: Rate limit exceeded (retry after 30s)",
            last_response_preview: '{"error": "rate_limit_exceeded", "retry_after": 30}',
          },
        },
        {
          subentry_id: "sub_legacy_webhook",
          name: "Legacy Alert Cleanup",
          slug: "legacy_webhook",
          action: "rest_less.legacy_webhook",
          enabled: false,
          method: "DELETE",
          url_display: "https://legacy.demo.local/alerts",
          auth_type: "basic",
          auth_header_name: "Authorization",
          content_type: "application/json",
          verify_ssl: false,
          timeout: 10,
          create_button: false,
          button_entity_id: null,
          sim_status: 200,
          diagnostics: {
            last_triggered: null,
            last_status_code: null,
            last_duration_ms: null,
            last_error: null,
            last_response_preview: null,
          },
        },
      ];
      this.state = this.getStateForUser();
      this._notifySubscribers();
    }

    _slugify(raw) {
      return (
        String(raw || "command")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 40) || "command"
      );
    }

    _renderTemplate(str, variables) {
      const vars = variables && typeof variables === "object" ? variables : {};
      return String(str || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
        if (Object.prototype.hasOwnProperty.call(vars, key)) {
          return String(vars[key]);
        }
        return `{{ ${key} }}`;
      });
    }

    getStateForUser(user = null) {
      const isAdmin = user ? Boolean(user.is_admin) : true;
      const sorted = [...this.commands]
        .sort((a, b) => Number(!a.enabled) - Number(!b.enabled) || a.name.localeCompare(b.name))
        .map((c) => {
          const item = deepClone(c);
          if (!isAdmin) {
            item.url_display = "";
            if (item.diagnostics && typeof item.diagnostics === "object") {
              item.diagnostics.last_response_preview = null;
            }
          }
          return item;
        });
      return {
        entry_id: "rest_less_demo_hub",
        title: "RESTless",
        meta: { revision: this.revision },
        settings: {
          admin_control_only: Boolean(this.settings.admin_control_only),
          allow_local_file_bodies: Boolean(this.settings.allow_local_file_bodies),
        },
        commands: sorted,
      };
    }

    subscribe(getUserFn, cb) {
      const entry = { getUserFn, cb };
      this.subscribers.add(entry);
      try {
        const u = typeof getUserFn === "function" ? getUserFn() : null;
        cb(this.getStateForUser(u));
      } catch (_) {}
      return () => {
        this.subscribers.delete(entry);
      };
    }

    _notifySubscribers() {
      this.state = this.getStateForUser({ is_admin: true });
      for (const sub of this.subscribers) {
        try {
          const u = typeof sub.getUserFn === "function" ? sub.getUserFn() : null;
          sub.cb(this.getStateForUser(u));
        } catch (_) {}
      }
    }

    resolveSignedMediaUrl(url) {
      return url;
    }

    async mutate(user, action, payload = {}) {
      const isAdmin = Boolean(user && user.is_admin);
      const act = String(action || "");

      if (act === "set_admin_control_only") {
        if (!isAdmin) {
          throw new Error("Only Home Assistant administrators can modify admin_control_only.");
        }
        this.settings.admin_control_only = Boolean(payload.admin_control_only);
        this.revision += 1;
        this._notifySubscribers();
        return { state: this.getStateForUser(), meta: { revision: this.revision } };
      }

      if (act === "set_allow_local_file_bodies") {
        if (!isAdmin) {
          throw new Error("Only Home Assistant administrators can modify allow_local_file_bodies.");
        }
        this.settings.allow_local_file_bodies = Boolean(payload.allow_local_file_bodies);
        this.revision += 1;
        this._notifySubscribers();
        return { state: this.getStateForUser(), meta: { revision: this.revision } };
      }

      if (act === "trigger_command") {
        if (this.settings.admin_control_only && !isAdmin) {
          throw new Error("Administrator control lock is enabled for RESTless commands.");
        }
        const targetSlug = String(payload.slug || "").trim();
        const targetSubId = String(payload.subentry_id || "").trim();
        const cmd = this.commands.find(
          (c) => (targetSubId && c.subentry_id === targetSubId) || (targetSlug && c.slug === targetSlug)
        );
        if (!cmd) {
          throw new Error(`RESTless command '${targetSlug || targetSubId}' was not found.`);
        }
        if (!cmd.enabled) {
          throw new Error(`RESTless command '${cmd.name}' is currently disabled.`);
        }

        const variables =
          payload.variables && typeof payload.variables === "object" ? deepClone(payload.variables) : {};
        const simDelay = 120 + Math.floor(Math.random() * 110);
        await new Promise((r) => setTimeout(r, simDelay));

        const renderedUrl = this._renderTemplate(cmd.url_display, variables);
        let renderedFileBody = null;
        if (typeof cmd.payload_template === "string" && cmd.payload_template.startsWith("@")) {
          const fileVars = { script_name: "weekend", ...variables };
          renderedFileBody = this._renderTemplate(cmd.payload_template, fileVars);
          if (!this.settings.allow_local_file_bodies) {
            const errMsg =
              "Local file bodies (@...) are disabled. Enable 'Allow local file bodies (rest_less_files)' in the admin Settings Gear or OptionsFlow.";
            cmd.diagnostics = {
              last_triggered: nowIso(),
              last_status_code: null,
              last_duration_ms: simDelay,
              last_error: errMsg,
              last_response_preview: null,
            };
            this.revision += 1;
            this._notifySubscribers();
            this.logFn("Mock HTTP", `${cmd.method} ${renderedUrl} -> BLOCKED (${renderedFileBody})`);
            throw new Error(errMsg);
          }
        }
        const status = Number(cmd.sim_status || 200);
        const ts = nowIso();
        let responseJson = null;
        let lastError = null;

        if (status >= 200 && status < 300) {
          responseJson = {
            ok: true,
            simulated: true,
            action: cmd.action,
            method: cmd.method,
            url: renderedUrl,
            ...(renderedFileBody
              ? {
                  local_file_body: renderedFileBody,
                  content_type: cmd.content_type || "text/plain",
                  raw_bytes_sent: 38,
                }
              : {}),
            variables,
            timestamp: ts,
          };
        } else if (status === 429) {
          responseJson = {
            ok: false,
            error: "rate_limit_exceeded",
            retry_after: 30,
            simulated: true,
          };
          lastError = "HTTP 429: Rate limit exceeded (retry after 30s)";
        } else if (status === 400) {
          responseJson = {
            ok: false,
            error: "bad_request",
            message: "Simulated 400 validation error",
            simulated: true,
          };
          lastError = "HTTP 400: Bad Request (simulated)";
        } else {
          responseJson = {
            ok: false,
            error: "upstream_error",
            message: `Simulated HTTP ${status} response`,
            simulated: true,
          };
          lastError = `HTTP ${status}: Upstream error (simulated)`;
        }

        const content = JSON.stringify(responseJson, null, 2);
        cmd.diagnostics = {
          last_triggered: ts,
          last_status_code: status,
          last_duration_ms: simDelay,
          last_error: lastError,
          last_response_preview: content.slice(0, 500),
        };
        this.lastExecution = {
          action: cmd.action,
          name: cmd.name,
          method: cmd.method,
          rendered_url: renderedUrl,
          auth_type: cmd.auth_type,
          variables,
          duration_ms: simDelay,
          timestamp: ts,
          user: user?.name || "Admin",
          response: {
            status,
            content,
            json: responseJson,
          },
        };
        this.revision += 1;
        this._notifySubscribers();
        this.logFn(
          "Mock HTTP",
          `${cmd.method} ${renderedUrl} -> HTTP ${status} (${simDelay} ms, offline)`
        );
        return {
          response: this.lastExecution.response,
          state: this.getStateForUser(),
          meta: { revision: this.revision },
        };
      }

      throw new Error(`Unsupported action '${act}'.`);
    }

    addCommand({ name, method, url, auth_type, sim_status }) {
      const cleanName = String(name || "").trim() || "Custom Webhook";
      let baseSlug = this._slugify(cleanName);
      let slug = baseSlug;
      let idx = 2;
      while (this.commands.some((c) => c.slug === slug)) {
        slug = `${baseSlug}_${idx++}`;
      }
      const cmd = {
        subentry_id: `sub_${slug}_${Date.now().toString(36)}`,
        name: cleanName,
        slug,
        action: `rest_less.${slug}`,
        enabled: true,
        method: String(method || "POST").toUpperCase(),
        url_display: String(url || "https://api.demo.local/action").trim(),
        auth_type: String(auth_type || "none"),
        auth_header_name: "X-API-Key",
        content_type: "application/json",
        verify_ssl: true,
        timeout: 10,
        create_button: true,
        button_entity_id: `button.rest_less_${slug}`,
        sim_status: Number(sim_status || 200),
        diagnostics: {
          last_triggered: null,
          last_status_code: null,
          last_duration_ms: null,
          last_error: null,
          last_response_preview: null,
        },
      };
      this.commands.unshift(cmd);
      this.revision += 1;
      this._notifySubscribers();
      this.logFn("Hub Add", `Registered ${cmd.action} (${cmd.method} ${cmd.url_display})`);
      return cmd;
    }

    importFromCurl(rawCurl) {
      const normalized = String(rawCurl || "").replace(/\\\r?\n/g, " ").trim();
      if (!normalized || !/^curl\b/i.test(normalized)) {
        throw new Error("Command must start with 'curl' and include an HTTP/HTTPS URL.");
      }
      const methodMatch = normalized.match(/(?:-X|--request)\s+["']?([A-Za-z]+)["']?/);
      const hasData = /(?:^|\s)(?:-d|--data|--data-raw|--data-binary)\s+/.test(normalized);
      const method = (methodMatch ? methodMatch[1] : hasData ? "POST" : "GET").toUpperCase();
      const urlMatch = normalized.match(/https?:\/\/[^\s"'\\]+/i);
      if (!urlMatch) {
        throw new Error("No valid http:// or https:// URL found in cURL command.");
      }
      const url = urlMatch[0];
      let auth_type = "none";
      if (/Authorization:\s*Bearer\b/i.test(normalized)) auth_type = "bearer";
      else if (/(?:^|\s)(?:-u|--user)\s+/.test(normalized) || /Authorization:\s*Basic\b/i.test(normalized)) auth_type = "basic";
      else if (/X-API-Key:/i.test(normalized)) auth_type = "api_key";

      let derivedName = "Imported cURL Command";
      try {
        const parsed = new URL(url);
        const seg = parsed.pathname.split("/").filter(Boolean).pop() || parsed.hostname;
        derivedName = `${method} ${seg.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}`;
      } catch (_) {}

      return this.addCommand({
        name: derivedName,
        method,
        url,
        auth_type,
        sim_status: 200,
      });
    }

    toggleEnabled(subentryId) {
      const cmd = this.commands.find((c) => c.subentry_id === subentryId);
      if (!cmd) return;
      cmd.enabled = !cmd.enabled;
      this.revision += 1;
      this._notifySubscribers();
      this.logFn("Hub Toggle", `${cmd.action} -> ${cmd.enabled ? "Enabled" : "Disabled"}`);
    }

    cycleSimStatus(subentryId) {
      const cmd = this.commands.find((c) => c.subentry_id === subentryId);
      if (!cmd) return;
      const cycle = [200, 201, 400, 429, 500];
      const idx = cycle.indexOf(Number(cmd.sim_status || 200));
      cmd.sim_status = cycle[(idx + 1) % cycle.length];
      this.revision += 1;
      this._notifySubscribers();
      this.logFn("Mock Status", `${cmd.action} next run will simulate HTTP ${cmd.sim_status}`);
    }

    deleteCommand(subentryId) {
      const idx = this.commands.findIndex((c) => c.subentry_id === subentryId);
      if (idx < 0) return;
      const [removed] = this.commands.splice(idx, 1);
      this.revision += 1;
      this._notifySubscribers();
      this.logFn("Hub Delete", `Removed ${removed.action}`);
    }
  }

  // Initialize Fake Python Backend if integration
  const pyBackend = isIntegration
    ? domain === "rest_less"
      ? new RestlessDemoBackend(pushLog)
      : new FakePythonIntegrationBackend(cfg, pushLog)
    : null;

  // Intercept window.fetch for `/api/<domain>/image` so direct `fetch()` calls in cards work on GH Pages
  if (isIntegration && pyBackend) {
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const rawUrl = typeof input === "string" ? input : input?.url || "";
      if (rawUrl.includes(`/api/${domain}/image`)) {
        const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        if (method === "POST") {
          const uploaded = await pyBackend.uploadImageFromFormData(init?.body);
          return new Response(JSON.stringify(uploaded), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        const resolved = pyBackend.resolveSignedMediaUrl(rawUrl);
        return origFetch(resolved);
      }
      return origFetch(input, init);
    };
  }

  // State machine & reference-diffed `hass` builder
  let activeTheme = "dark";
  let activeUserRole = "admin";
  let activeLayout = "card";
  let activeCardTag = slug;
  let statesMap = buildDefaultFakeStates(cfg.extra_entities || {});
  let autoFluctuateTimer = null;
  let cardEl = null;
  let splitEditorEl = null;

  const getActiveUser = () => USERS[activeUserRole] || USERS.admin;

  const pageBaseDir = new URL("./", window.location.href).href;

  function buildEntityRegistry(states) {
    const reg = {};
    for (const entityId of Object.keys(states)) {
      reg[entityId] = {
        entity_id: entityId,
        name: null,
        icon: states[entityId]?.attributes?.icon || null,
        area_id: "living_room",
        device_id: `dev_${entityId.replace(".", "_")}`,
        platform: domain || "demo",
      };
    }
    return reg;
  }

  const areasRegistry = {
    living_room: { area_id: "living_room", name: "Living Room", floor_id: "ground_floor", icon: "mdi:sofa" },
  };
  const floorsRegistry = {
    ground_floor: { floor_id: "ground_floor", name: "Ground Floor", level: 0 },
  };

  async function handleWsCommand(msg) {
    const wsType = String(msg?.type || "");
    const actionSuffix = wsType === `${domain}/mutate` && msg?.action ? ` (${msg.action})` : "";
    pushLog("WS", `${wsType}${actionSuffix}`);

    if (wsType === "frontend/get_user_data") {
      const key = `forge_sbx_ud_${getActiveUser().id}_${msg.key || "default"}`;
      let val = null;
      try {
        const raw = window.sessionStorage.getItem(key);
        val = raw ? JSON.parse(raw) : null;
      } catch (_) {}
      return { value: val };
    }

    if (wsType === "frontend/set_user_data") {
      const key = `forge_sbx_ud_${getActiveUser().id}_${msg.key || "default"}`;
      try {
        if (msg.value === null || msg.value === undefined) {
          window.sessionStorage.removeItem(key);
        } else {
          window.sessionStorage.setItem(key, JSON.stringify(msg.value));
        }
      } catch (_) {}
      return {};
    }

    if (wsType === "config/area_registry/list") {
      return Object.values(areasRegistry);
    }
    if (wsType === "config/entity_registry/list") {
      return Object.values(buildEntityRegistry(statesMap));
    }
    if (wsType === "lovelace/resources") {
      return [];
    }
    if (wsType === "history/history_during_period" || wsType === "recorder/statistics_during_period") {
      const ids = msg.entity_ids || msg.statistic_ids || ["sensor.energy_usage"];
      const out = {};
      const baseNum = Number(statesMap["sensor.energy_usage"]?.state || 1.8) || 1.8;
      for (const id of ids) {
        out[id] = Array.from({ length: 12 }, (_, idx) => {
          const tsSec = Math.floor((Date.now() - (11 - idx) * 1800 * 1000) / 1000);
          const v = Number((baseNum + Math.sin(idx * 0.7) * 0.65).toFixed(2));
          return { s: String(v), lu: tsSec, mean: v, state: v, start: tsSec * 1000 };
        });
      }
      return out;
    }

    if (isIntegration && pyBackend) {
      if (wsType === `${domain}/get_state`) {
        return pyBackend.getStateForUser(getActiveUser());
      }
      if (wsType === `${domain}/household_users`) {
        return [
          { id: USERS.admin.id, name: USERS.admin.name, is_admin: true },
          { id: USERS.member.id, name: USERS.member.name, is_admin: false },
          { id: USERS.guest.id, name: USERS.guest.name, is_admin: false },
        ];
      }
      if (wsType === `${domain}/mutate`) {
        try {
          const res = await pyBackend.mutate(
            getActiveUser(),
            msg.action,
            msg.payload || {},
            msg.op_id || null
          );
          renderBackendInspector();
          pushLog("WS OK", `${msg.action || "mutate"} -> rev ${res?.meta?.revision ?? "?"}`);
          return res;
        } catch (err) {
          pushLog("WS ERROR", `${msg.action || "mutate"}: ${err?.message || err}`);
          throw err;
        }
      }
      if (wsType.startsWith(`${domain}/`)) {
        return pyBackend.getStateForUser(getActiveUser());
      }
    }

    return {};
  }

  async function handleServiceCall(svcDomain, service, serviceData = {}, target = {}) {
    pushLog("Service", `${svcDomain}.${service} ${JSON.stringify(serviceData || {})}`);
    const rawTargetId =
      serviceData?.entity_id ||
      target?.entity_id ||
      (svcDomain === "light"
        ? "light.living_room"
        : svcDomain === "climate"
          ? "climate.living_room"
          : svcDomain === "media_player"
            ? "media_player.lounge_speaker"
            : "");
    const targetIds = Array.isArray(rawTargetId) ? rawTargetId : rawTargetId ? [rawTargetId] : [];

    if (svcDomain === "light") {
      for (const id of targetIds) {
        const cur = statesMap[id];
        if (!cur) continue;
        const nextState =
          service === "turn_off" ? "off" : service === "toggle" ? (cur.state === "on" ? "off" : "on") : "on";
        const nextAttrs = { ...cur.attributes };
        if (serviceData.brightness !== undefined) nextAttrs.brightness = Number(serviceData.brightness);
        if (serviceData.brightness_pct !== undefined) {
          nextAttrs.brightness = Math.round((Number(serviceData.brightness_pct) / 100) * 255);
        }
        if (Array.isArray(serviceData.rgb_color)) nextAttrs.rgb_color = serviceData.rgb_color;
        if (Array.isArray(serviceData.hs_color)) nextAttrs.hs_color = serviceData.hs_color;
        mutateEntityState(id, nextState, nextAttrs);
      }
      return {};
    }

    if (svcDomain === "climate") {
      for (const id of targetIds) {
        const cur = statesMap[id];
        if (!cur) continue;
        const nextMode = serviceData.hvac_mode || cur.state;
        const nextAttrs = { ...cur.attributes };
        if (serviceData.temperature !== undefined) nextAttrs.temperature = Number(serviceData.temperature);
        if (serviceData.target_temp_low !== undefined) nextAttrs.target_temp_low = Number(serviceData.target_temp_low);
        if (serviceData.target_temp_high !== undefined) nextAttrs.target_temp_high = Number(serviceData.target_temp_high);
        mutateEntityState(id, nextMode, nextAttrs);
      }
      return {};
    }

    if (svcDomain === "media_player") {
      for (const id of targetIds) {
        const cur = statesMap[id];
        if (!cur) continue;
        let nextSt = cur.state;
        if (service === "media_play") nextSt = "playing";
        else if (service === "media_pause") nextSt = "paused";
        else if (service === "media_stop") nextSt = "idle";
        else if (service === "media_play_pause") nextSt = cur.state === "playing" ? "paused" : "playing";
        const nextAttrs = { ...cur.attributes };
        if (serviceData.volume_level !== undefined) nextAttrs.volume_level = Number(serviceData.volume_level);
        if (serviceData.is_volume_muted !== undefined) nextAttrs.is_volume_muted = Boolean(serviceData.is_volume_muted);
        mutateEntityState(id, nextSt, nextAttrs);
      }
      return {};
    }

    if (svcDomain === "homeassistant") {
      for (const id of targetIds) {
        const cur = statesMap[id];
        if (!cur) continue;
        const nextSt =
          service === "turn_off" ? "off" : service === "turn_on" ? "on" : cur.state === "on" ? "off" : "on";
        mutateEntityState(id, nextSt, cur.attributes);
      }
      return {};
    }

    if (svcDomain === "weather" && service === "get_forecasts") {
      const out = {};
      for (const id of targetIds.length ? targetIds : ["weather.home"]) {
        out[id] = { forecast: buildForecastEntries(statesMap[id]) };
      }
      return { response: out };
    }

    if (isIntegration && pyBackend && svcDomain === domain) {
      pyBackend.mutate(getActiveUser(), service, serviceData || {});
      renderBackendInspector();
      return {};
    }

    return {};
  }

  const connectionShim = {
    sendMessagePromise: (msg) => handleWsCommand(msg),
    subscribeMessage: async (callback, subscribeMsg) => {
      const wsType = String(subscribeMsg?.type || "");
      pushLog("WS Subscribe", wsType);
      if (isIntegration && pyBackend && wsType === `${domain}/subscribe`) {
        return pyBackend.subscribe(getActiveUser, callback);
      }
      if (wsType === "weather/subscribe_forecast") {
        const entId = subscribeMsg.entity_id || "weather.home";
        callback({ type: subscribeMsg.forecast_type || "daily", forecast: buildForecastEntries(statesMap[entId]) });
        return () => {};
      }
      return () => {};
    },
    subscribeEvents: async (_cb, eventType) => {
      pushLog("Event Subscribe", eventType || "*");
      return () => {};
    },
  };

  function createHassSnapshot() {
    const darkMode = activeTheme === "dark";
    const devicesRegistry = {};
    for (const entityId of Object.keys(statesMap)) {
      const devId = `dev_${entityId.replace(".", "_")}`;
      devicesRegistry[devId] = {
        id: devId,
        name: statesMap[entityId]?.attributes?.friendly_name || entityId,
        area_id: "living_room",
      };
    }

    return {
      states: statesMap,
      entities: buildEntityRegistry(statesMap),
      devices: devicesRegistry,
      areas: areasRegistry,
      floors: floorsRegistry,
      services: cfg.services || {},
      config: {
        latitude: 37.7749,
        longitude: -122.4194,
        elevation: 12,
        unit_system: {
          length: "km",
          mass: "kg",
          pressure: "hPa",
          temperature: "°C",
          volume: "L",
          wind_speed: "km/h",
        },
        location_name: "Sandbox Home",
        time_zone: "UTC",
        components: ["frontend", "lovelace", "sun", "weather", "light", "climate", "media_player", ...(isIntegration ? [domain] : [])],
        version: "2026.12.0",
        state: "RUNNING",
      },
      user: getActiveUser(),
      themes: {
        default_theme: "default",
        default_dark_theme: null,
        themes: {},
        darkMode,
        theme: "default",
      },
      selectedTheme: { theme: "default", dark: darkMode },
      language: "en",
      selectedLanguage: "en",
      locale: {
        language: "en",
        number_format: "language",
        time_format: "24",
        date_format: "language",
        time_zone: "local",
        first_weekday: "monday",
      },
      panels: {},
      connected: true,
      connection: connectionShim,
      auth: {
        data: {
          hassUrl: pageBaseDir,
          access_token: "sandbox_static_token",
        },
      },
      hassUrl(path = "") {
        const clean = String(path || "");
        if (/^(?:https?:|data:|blob:)/i.test(clean)) return clean;
        return new URL(clean.replace(/^\/+/, ""), pageBaseDir).href;
      },
      callService: handleServiceCall,
      callWS: handleWsCommand,
      callApi: async (method, apiPath, parameters) => {
        pushLog(`API ${method}`, apiPath);
        if (isIntegration && pyBackend && String(apiPath).includes(`${domain}/image`)) {
          if (String(method).toUpperCase() === "POST") {
            return pyBackend.uploadImageFromFormData(parameters);
          }
        }
        return {};
      },
      fetchWithAuth: (path, init) => window.fetch(path, init),
      localize(key) {
        const tail = String(key || "").split(".").pop() || "";
        return tail.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      },
      loadBackendTranslation: async () => (key) => key,
      formatEntityState(stateObj, overrideState) {
        if (!stateObj) return "Unavailable";
        const raw = overrideState !== undefined ? overrideState : stateObj.state;
        const unit = stateObj.attributes?.unit_of_measurement;
        if (unit !== undefined && unit !== "" && !Number.isNaN(Number(raw))) {
          return `${raw} ${unit}`;
        }
        const s = String(raw ?? "");
        return s ? s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Unavailable";
      },
      formatEntityAttributeValue(stateObj, attr, overrideVal) {
        if (!stateObj) return "";
        const val = overrideVal !== undefined ? overrideVal : stateObj.attributes?.[attr];
        if (val === undefined || val === null) return "";
        if (attr.includes("temperature")) {
          return `${val} ${stateObj.attributes?.temperature_unit || stateObj.attributes?.unit_of_measurement || "°C"}`;
        }
        return String(val);
      },
      formatEntityAttributeName(_stateObj, attr) {
        return String(attr || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      },
      formatEntityStateToParts(stateObj, overrideState) {
        const raw = overrideState !== undefined ? overrideState : stateObj?.state ?? "";
        const unit = stateObj?.attributes?.unit_of_measurement;
        const parts = [{ type: "value", value: String(raw) }];
        if (unit) {
          parts.push({ type: "literal", value: " " }, { type: "unit", value: String(unit) });
        }
        return parts;
      },
      formatEntityAttributeValueToParts(stateObj, attr, overrideVal) {
        const val = overrideVal !== undefined ? overrideVal : stateObj?.attributes?.[attr] ?? "";
        return [{ type: "value", value: String(val) }];
      },
      formatEntityName(stateObj, nameSpec, options) {
        if (typeof nameSpec === "string") return nameSpec;
        const friendly = stateObj?.attributes?.friendly_name || stateObj?.entity_id || "";
        if (!nameSpec) return friendly;
        const items = Array.isArray(nameSpec) ? nameSpec : [nameSpec];
        const sep = options?.separator ?? " ";
        const resolved = items
          .map((item) => {
            if (!item || typeof item !== "object") return "";
            if (item.type === "text") return item.text || "";
            if (item.type === "area") return "Living Room";
            if (item.type === "floor") return "Ground Floor";
            return friendly;
          })
          .filter(Boolean);
        return resolved.join(sep) || friendly;
      },
    };
  }

  let currentHass = createHassSnapshot();

  function pushHassToMountedElements() {
    currentHass = createHassSnapshot();
    if (cardEl) {
      cardEl.hass = currentHass;
    }
    if (splitEditorEl) {
      splitEditorEl.hass = currentHass;
    }
    if (window.__FORGE_SANDBOX__) {
      window.__FORGE_SANDBOX__.hass = currentHass;
    }
  }

  function mutateEntityState(entityId, nextState, nextAttributes = null) {
    const prev = statesMap[entityId];
    if (!prev) return;
    const ts = nowIso();
    const updatedObj = {
      ...prev,
      state: String(nextState),
      attributes: nextAttributes ? { ...nextAttributes } : { ...prev.attributes },
      last_changed: String(nextState) !== prev.state ? ts : prev.last_changed,
      last_updated: ts,
    };
    // Reference-diff safe copy: unchanged entities keep their exact object identity!
    statesMap = {
      ...statesMap,
      [entityId]: updatedObj,
    };

    if (entityId === "weather.home" && statesMap["sun.sun"]) {
      const isNight = String(nextState) === "clear-night";
      statesMap = {
        ...statesMap,
        "sun.sun": {
          ...statesMap["sun.sun"],
          state: isNight ? "below_horizon" : "above_horizon",
          attributes: {
            ...statesMap["sun.sun"].attributes,
            elevation: isNight ? -14.2 : 41.8,
          },
          last_updated: ts,
        },
      };
    }

    pushHassToMountedElements();
    renderEntitiesPanel();
  }

  // Import primary and any companion card bundles
  const bundles = Array.isArray(cfg.bundles) && cfg.bundles.length > 0
    ? cfg.bundles
    : [
        {
          tag: slug,
          title: cfg.card_title,
          candidates: isIntegration
            ? [`./frontend/${slug}.js`, `./${domain}_static/${slug}.js`, `../custom_components/${domain}/frontend/${slug}.js`]
            : [`./${slug}.js`, `../${slug}.js`],
        },
      ];

  for (const bundle of bundles) {
    await importFirstAvailable(bundle.candidates);
  }

  const cardChoices = [];
  const seenCardTags = new Set();
  for (const b of bundles) {
    if (!b?.tag || seenCardTags.has(b.tag)) continue;
    seenCardTags.add(b.tag);
    cardChoices.push({ tag: b.tag, title: b.title || b.tag });
  }
  if (Array.isArray(window.customCards)) {
    for (const entry of window.customCards) {
      const candTag = String(entry?.type || "").replace(/^custom:/, "").trim();
      if (!candTag || seenCardTags.has(candTag) || !customElements.get(candTag)) continue;
      seenCardTags.add(candTag);
      cardChoices.push({ tag: candTag, title: entry?.name || candTag });
    }
  }

  if (cardChoices.length > 1) {
    const switcherWrap = document.getElementById("sbx-card-switcher-wrap");
    const switcher = document.getElementById("sbx-card-switcher");
    if (switcherWrap && switcher) {
      switcherWrap.hidden = false;
      switcher.innerHTML = cardChoices
        .map(
          (c) =>
            `<option value="${escapeSandboxHtml(c.tag)}" ${c.tag === activeCardTag ? "selected" : ""}>${escapeSandboxHtml(c.title)}</option>`
        )
        .join("");
      switcher.addEventListener("change", () => {
        activeCardTag = switcher.value;
        mountStage();
      });
    }
  }

  const stagePane = document.getElementById("sbx-stage-pane");
  const stageMount = document.getElementById("sbx-stage-mount");
  let activeCardConfigs = {};

  function getCardConfigForTag(tag) {
    if (activeCardConfigs[tag]) return deepClone(activeCardConfigs[tag]);
    const CardCtor = customElements.get(tag);
    let stub = {};
    if (CardCtor && typeof CardCtor.getStubConfig === "function") {
      try {
        stub = CardCtor.getStubConfig(currentHass, Object.keys(statesMap), Object.keys(statesMap)) || {};
      } catch (_) {
        stub = CardCtor.getStubConfig() || {};
      }
    }
    const seeded = {
      type: `custom:${tag}`,
      ...deepClone(stub),
      ...(tag === slug && cfg.initial_card_config ? deepClone(cfg.initial_card_config) : {}),
    };
    if (!seeded.card_id) {
      seeded.card_id = `sandbox_${tag.replace(/-/g, "_")}`;
    }
    activeCardConfigs[tag] = seeded;
    return deepClone(seeded);
  }

  function mountStage() {
    if (!stageMount || !stagePane) return;
    stagePane.dataset.layout = activeLayout;
    stageMount.innerHTML = "";
    splitEditorEl = null;

    let resolvedTag = activeCardTag;
    let CardCtor = customElements.get(resolvedTag);
    if (!CardCtor && Array.isArray(window.customCards) && window.customCards.length > 0) {
      for (const entry of window.customCards) {
        const candTag = String(entry?.type || "").replace(/^custom:/, "");
        if (candTag && customElements.get(candTag)) {
          resolvedTag = candTag;
          activeCardTag = candTag;
          CardCtor = customElements.get(candTag);
          break;
        }
      }
    }
    if (!CardCtor) {
      throw new Error(`Custom element <${activeCardTag}> did not register.`);
    }

    const cardConfig = getCardConfigForTag(resolvedTag);
    const el = document.createElement(resolvedTag);
    el.addEventListener("hass-more-info", (ev) => {
      pushLog("hass-more-info", ev.detail?.entityId || "(none)");
    });

    if (activeLayout === "panel") {
      const panelWrap = document.createElement("hui-panel-view");
      el.isPanel = true;
      el.setConfig(cardConfig);
      panelWrap.appendChild(el);
      stageMount.appendChild(panelWrap);
    } else if (activeLayout === "split-editor") {
      const cardCol = document.createElement("div");
      cardCol.style.minWidth = "0";
      el.setConfig(cardConfig);
      cardCol.appendChild(el);

      const editorCol = document.createElement("div");
      editorCol.className = "sbx-editor-card";
      editorCol.innerHTML = `<h2>Visual Card Editor (&lt;${activeCardTag}-editor&gt;)</h2>`;

      if (typeof CardCtor.getConfigElement === "function") {
        Promise.resolve(CardCtor.getConfigElement()).then((ed) => {
          if (!ed) return;
          splitEditorEl = ed;
          ed.hass = currentHass;
          if (typeof ed.setConfig === "function") {
            ed.setConfig(cardConfig);
          }
          ed.addEventListener("config-changed", (ev) => {
            const nextCfg = ev.detail?.config;
            if (!nextCfg) return;
            activeCardConfigs[activeCardTag] = deepClone(nextCfg);
            pushLog("config-changed", JSON.stringify(nextCfg));
            el.setConfig(deepClone(nextCfg));
            renderBackendInspector();
          });
          editorCol.appendChild(ed);
        });
      }
      stageMount.append(cardCol, editorCol);
    } else {
      el.isPanel = false;
      el.setConfig(cardConfig);
      stageMount.appendChild(el);
    }

    cardEl = el;
    cardEl.hass = currentHass;

    if (window.__FORGE_SANDBOX__) {
      window.__FORGE_SANDBOX__.cardEl = cardEl;
      window.__FORGE_SANDBOX__.activeCardTag = activeCardTag;
    }
    renderBackendInspector();
  }

  /* ------------------------------ UI Controls ---------------------------- */

  function renderEntitiesPanel() {
    const panel = document.getElementById("sbx-entities-panel");
    if (!panel) return;

    const light = statesMap["light.living_room"];
    const weather = statesMap["weather.home"];
    const energy = statesMap["sensor.energy_usage"];
    const motion = statesMap["binary_sensor.motion_occupancy"];
    const climate = statesMap["climate.living_room"];
    const media = statesMap["media_player.lounge_speaker"];

    const weatherConds = ["sunny", "partlycloudy", "cloudy", "rainy", "snowy", "lightning-rainy", "clear-night"];
    const hvacModes = ["off", "heat", "cool", "heat_cool"];
    const lightPresets = [
      { label: "Sky", rgb: [56, 189, 248], hs: [199, 78] },
      { label: "Warm", rgb: [251, 191, 36], hs: [43, 86] },
      { label: "Coral", rgb: [248, 113, 113], hs: [0, 74] },
      { label: "Mint", rgb: [52, 211, 153], hs: [158, 75] },
    ];

    panel.innerHTML = `
      <div class="sbx-entity-box" data-sandbox-entity="light.living_room">
        <div class="sbx-entity-head">
          <div>
            <div class="sbx-entity-name">1. Living Room Light</div>
            <div class="sbx-entity-id">light.living_room</div>
          </div>
          <button type="button" class="sbx-chip" data-act="toggle-light" data-active="${light.state === "on"}">
            ${light.state.toUpperCase()}
          </button>
        </div>
        <div class="sbx-field-row">
          <span>Brightness</span>
          <input type="range" min="0" max="255" step="5" value="${light.attributes.brightness ?? 196}" data-act="light-bri" aria-label="Light Brightness" />
          <span class="sbx-state-badge">${Math.round(((light.attributes.brightness ?? 0) / 255) * 100)}%</span>
        </div>
        <div class="sbx-chip-row">
          ${lightPresets
            .map(
              (p, idx) =>
                `<button type="button" class="sbx-chip" data-act="light-color" data-idx="${idx}">${p.label}</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="sbx-entity-box" data-sandbox-entity="weather.home">
        <div class="sbx-entity-head">
          <div>
            <div class="sbx-entity-name">2. Weather &amp; Sun</div>
            <div class="sbx-entity-id">weather.home + sun.sun (${statesMap["sun.sun"]?.state})</div>
          </div>
          <span class="sbx-state-badge">${weather.attributes.temperature}°C</span>
        </div>
        <div class="sbx-field-row">
          <span>Condition</span>
          <select class="sbx-select" data-act="weather-cond" aria-label="Weather Condition">
            ${weatherConds
              .map((c) => `<option value="${c}" ${weather.state === c ? "selected" : ""}>${c}</option>`)
              .join("")}
          </select>
        </div>
        <div class="sbx-field-row">
          <span>Temp</span>
          <input type="range" min="-10" max="42" step="0.5" value="${weather.attributes.temperature}" data-act="weather-temp" aria-label="Outdoor Temperature" />
          <span>Wind ${weather.attributes.wind_speed} km/h</span>
        </div>
      </div>

      <div class="sbx-entity-box" data-sandbox-entity="sensor.energy_usage">
        <div class="sbx-entity-head">
          <div>
            <div class="sbx-entity-name">3. Power Telemetry &amp; Occupancy</div>
            <div class="sbx-entity-id">sensor.energy_usage</div>
          </div>
          <span class="sbx-state-badge">${energy.state === "unavailable" ? "unavailable" : `${energy.state} kW`}</span>
        </div>
        <div class="sbx-field-row">
          <span>Load</span>
          <input type="range" min="0.1" max="9.5" step="0.1" value="${Number(energy.state) || 1.8}" data-act="energy-val" aria-label="Power Load kW" />
        </div>
        <div class="sbx-chip-row">
          <button type="button" class="sbx-chip" data-act="energy-auto" data-active="${Boolean(autoFluctuateTimer)}">Auto-Fluctuate</button>
          <button type="button" class="sbx-chip" data-act="energy-unavail" data-active="${energy.state === "unavailable"}">Unavailable</button>
          <button type="button" class="sbx-chip" data-act="toggle-motion" data-active="${motion.state === "on"}">Occupancy: ${motion.state}</button>
        </div>
      </div>

      <div class="sbx-entity-box" data-sandbox-entity="climate.living_room">
        <div class="sbx-entity-head">
          <div>
            <div class="sbx-entity-name">4. HVAC Thermostat</div>
            <div class="sbx-entity-id">climate.living_room</div>
          </div>
          <span class="sbx-state-badge">${climate.attributes.temperature}°C</span>
        </div>
        <div class="sbx-field-row">
          <span>Mode</span>
          <select class="sbx-select" data-act="climate-mode" aria-label="HVAC Mode">
            ${hvacModes
              .map((m) => `<option value="${m}" ${climate.state === m ? "selected" : ""}>${m}</option>`)
              .join("")}
          </select>
          <input type="range" min="16" max="29" step="0.5" value="${climate.attributes.temperature}" data-act="climate-temp" aria-label="Target Temperature" />
        </div>
      </div>

      <div class="sbx-entity-box" data-sandbox-entity="media_player.lounge_speaker">
        <div class="sbx-entity-head">
          <div>
            <div class="sbx-entity-name">5. Lounge Media Speaker</div>
            <div class="sbx-entity-id">media_player.lounge_speaker</div>
          </div>
          <button type="button" class="sbx-chip" data-act="media-toggle" data-active="${media.state === "playing"}">
            ${media.state}
          </button>
        </div>
        <div class="sbx-field-row">
          <span>${media.attributes.media_title}</span>
          <input type="range" min="0" max="1" step="0.05" value="${media.attributes.volume_level}" data-act="media-vol" aria-label="Speaker Volume" />
        </div>
      </div>
    `;

    panel.querySelector('[data-act="toggle-light"]')?.addEventListener("click", () => {
      handleServiceCall("light", "toggle", { entity_id: "light.living_room" });
    });
    panel.querySelector('[data-act="light-bri"]')?.addEventListener("change", (ev) => {
      handleServiceCall("light", "turn_on", { entity_id: "light.living_room", brightness: Number(ev.target.value) });
    });
    for (const chip of panel.querySelectorAll('[data-act="light-color"]')) {
      chip.addEventListener("click", () => {
        const p = lightPresets[Number(chip.dataset.idx || 0)];
        if (p) {
          handleServiceCall("light", "turn_on", {
            entity_id: "light.living_room",
            rgb_color: p.rgb,
            hs_color: p.hs,
          });
        }
      });
    }
    panel.querySelector('[data-act="weather-cond"]')?.addEventListener("change", (ev) => {
      mutateEntityState("weather.home", ev.target.value);
    });
    panel.querySelector('[data-act="weather-temp"]')?.addEventListener("change", (ev) => {
      mutateEntityState("weather.home", weather.state, {
        ...weather.attributes,
        temperature: Number(ev.target.value),
      });
    });
    panel.querySelector('[data-act="energy-val"]')?.addEventListener("change", (ev) => {
      mutateEntityState("sensor.energy_usage", Number(ev.target.value).toFixed(2));
    });
    panel.querySelector('[data-act="energy-auto"]')?.addEventListener("click", () => {
      if (autoFluctuateTimer) {
        clearInterval(autoFluctuateTimer);
        autoFluctuateTimer = null;
      } else {
        autoFluctuateTimer = setInterval(() => {
          const base = Number(statesMap["sensor.energy_usage"]?.state) || 1.8;
          const next = Math.max(0.2, Math.min(9.2, base + (Math.random() - 0.48) * 0.45));
          mutateEntityState("sensor.energy_usage", next.toFixed(2));
        }, 1600);
      }
      renderEntitiesPanel();
    });
    panel.querySelector('[data-act="energy-unavail"]')?.addEventListener("click", () => {
      mutateEntityState("sensor.energy_usage", energy.state === "unavailable" ? "1.84" : "unavailable");
    });
    panel.querySelector('[data-act="toggle-motion"]')?.addEventListener("click", () => {
      mutateEntityState("binary_sensor.motion_occupancy", motion.state === "on" ? "off" : "on");
    });
    panel.querySelector('[data-act="climate-mode"]')?.addEventListener("change", (ev) => {
      handleServiceCall("climate", "set_hvac_mode", {
        entity_id: "climate.living_room",
        hvac_mode: ev.target.value,
      });
    });
    panel.querySelector('[data-act="climate-temp"]')?.addEventListener("change", (ev) => {
      handleServiceCall("climate", "set_temperature", {
        entity_id: "climate.living_room",
        temperature: Number(ev.target.value),
      });
    });
    panel.querySelector('[data-act="media-toggle"]')?.addEventListener("click", () => {
      handleServiceCall("media_player", "media_play_pause", { entity_id: "media_player.lounge_speaker" });
    });
    panel.querySelector('[data-act="media-vol"]')?.addEventListener("change", (ev) => {
      handleServiceCall("media_player", "volume_set", {
        entity_id: "media_player.lounge_speaker",
        volume_level: Number(ev.target.value),
      });
    });
  }

  function renderBackendInspector() {
    const hubPanel = document.getElementById("sbx-hub-panel");
    const responsePanel = document.getElementById("sbx-response-panel");

    if (domain === "rest_less" && pyBackend && hubPanel) {
      const snap = pyBackend.getStateForUser();
      const cmds = snap.commands || [];
      const lockOn = Boolean(snap.settings?.admin_control_only);

      hubPanel.innerHTML = `
        <div class="sbx-entity-box">
          <div class="sbx-entity-head">
            <div class="sbx-entity-name">Offline Mock Server</div>
            <span class="sbx-state-badge">${cmds.filter((c) => c.enabled).length} Active / ${cmds.length} Total</span>
          </div>
          <div class="sbx-note">
            Click <strong>Run</strong> on any command in the card to simulate an outbound HTTP call locally (zero live internet requests). Switch <strong>User</strong> above to test <strong>Admin Control Lock</strong> (${lockOn ? "ON" : "OFF"}).
          </div>
        </div>

        <div class="sbx-entity-box">
          <div class="sbx-entity-head">
            <div class="sbx-entity-name">Configured Subentries</div>
            <span class="sbx-state-badge">rev ${pyBackend.revision || 1}</span>
          </div>
          <div class="sbx-form-grid" id="sbx-rl-cmd-list">
            ${
              cmds.length === 0
                ? `<div class="sbx-note">No commands configured. Add one below or import a cURL command.</div>`
                : cmds
                    .map(
                      (c) => `
                  <div class="sbx-hub-cmd-row" data-sub-id="${escapeSandboxHtml(c.subentry_id)}">
                    <div class="sbx-hub-cmd-meta">
                      <span class="sbx-hub-cmd-name">${escapeSandboxHtml(c.method)} · ${escapeSandboxHtml(c.name)}</span>
                      <span class="sbx-hub-cmd-sub">${escapeSandboxHtml(c.action)} · mock ${c.sim_status || 200}</span>
                    </div>
                    <div class="sbx-hub-cmd-actions">
                      <button type="button" class="sbx-chip" data-rl-act="status" data-sub-id="${escapeSandboxHtml(c.subentry_id)}" title="Cycle simulated HTTP status">HTTP ${c.sim_status || 200}</button>
                      <button type="button" class="sbx-chip" data-rl-act="toggle" data-sub-id="${escapeSandboxHtml(c.subentry_id)}" data-active="${c.enabled}">${c.enabled ? "On" : "Off"}</button>
                      <button type="button" class="sbx-chip" data-rl-act="delete" data-sub-id="${escapeSandboxHtml(c.subentry_id)}" title="Remove command">×</button>
                    </div>
                  </div>`
                    )
                    .join("")
            }
          </div>
        </div>

        <div class="sbx-entity-box">
          <div class="sbx-entity-name">Add Mock Command</div>
          <form class="sbx-form-grid" id="sbx-rl-add-form">
            <input type="text" class="sbx-input" id="sbx-rl-name" placeholder="Command name (e.g. Restart NAS)" required />
            <div class="sbx-form-row-2">
              <select class="sbx-select" id="sbx-rl-method" aria-label="HTTP Method">
                <option value="POST">POST</option>
                <option value="GET">GET</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>
              <select class="sbx-select" id="sbx-rl-status" aria-label="Simulated HTTP Status">
                <option value="200">Mock HTTP 200</option>
                <option value="201">Mock HTTP 201</option>
                <option value="400">Mock HTTP 400</option>
                <option value="429">Mock HTTP 429</option>
                <option value="500">Mock HTTP 500</option>
              </select>
            </div>
            <input type="text" class="sbx-input" id="sbx-rl-url" value="https://api.demo.local/v1/trigger?room={{ room }}" placeholder="Mock URL" />
            <div class="sbx-form-row-2">
              <select class="sbx-select" id="sbx-rl-auth" aria-label="Auth Type">
                <option value="bearer">Bearer Token</option>
                <option value="none">No Auth</option>
                <option value="api_key">X-API-Key</option>
                <option value="basic">Basic Auth</option>
              </select>
              <button type="submit" class="sbx-btn" data-variant="primary">Add Command</button>
            </div>
          </form>
        </div>

        <div class="sbx-entity-box">
          <div class="sbx-entity-head">
            <div class="sbx-entity-name">Import from cURL</div>
            <button type="button" class="sbx-chip" id="sbx-rl-curl-sample">Load Example</button>
          </div>
          <div class="sbx-form-grid">
            <textarea class="sbx-textarea" id="sbx-rl-curl-input" placeholder='curl -X POST https://api.demo.local/reboot -H "Authorization: Bearer demo" -d "force=true"'></textarea>
            <div class="sbx-field-row">
              <span class="sbx-note" id="sbx-rl-curl-msg">Parses -X, -H, -u, -d, and URL offline.</span>
              <button type="button" class="sbx-btn" id="sbx-rl-curl-btn">Import</button>
            </div>
          </div>
        </div>
      `;

      for (const btn of hubPanel.querySelectorAll("[data-rl-act]")) {
        btn.addEventListener("click", () => {
          const id = btn.dataset.subId;
          const act = btn.dataset.rlAct;
          if (act === "toggle") pyBackend.toggleEnabled(id);
          else if (act === "status") pyBackend.cycleSimStatus(id);
          else if (act === "delete") pyBackend.deleteCommand(id);
          renderBackendInspector();
        });
      }

      hubPanel.querySelector("#sbx-rl-add-form")?.addEventListener("submit", (ev) => {
        ev.preventDefault();
        pyBackend.addCommand({
          name: hubPanel.querySelector("#sbx-rl-name")?.value,
          method: hubPanel.querySelector("#sbx-rl-method")?.value,
          url: hubPanel.querySelector("#sbx-rl-url")?.value,
          auth_type: hubPanel.querySelector("#sbx-rl-auth")?.value,
          sim_status: Number(hubPanel.querySelector("#sbx-rl-status")?.value || 200),
        });
        renderBackendInspector();
      });

      hubPanel.querySelector("#sbx-rl-curl-sample")?.addEventListener("click", () => {
        const ta = hubPanel.querySelector("#sbx-rl-curl-input");
        if (ta) {
          ta.value =
            'curl -X POST https://router.demo.local/api/reboot -H "Authorization: Bearer demo-token" -d "force=true"';
        }
      });

      hubPanel.querySelector("#sbx-rl-curl-btn")?.addEventListener("click", () => {
        const ta = hubPanel.querySelector("#sbx-rl-curl-input");
        const msgEl = hubPanel.querySelector("#sbx-rl-curl-msg");
        try {
          const added = pyBackend.importFromCurl(ta?.value || "");
          renderBackendInspector();
          const refreshedMsg = document.getElementById("sbx-rl-curl-msg");
          if (refreshedMsg) refreshedMsg.textContent = `Imported ${added.action}!`;
        } catch (err) {
          if (msgEl) msgEl.textContent = err?.message || "Invalid cURL command.";
        }
      });
    }

    if (responsePanel) {
      const exec = pyBackend?.lastExecution;
      if (!exec) {
        responsePanel.innerHTML = `
          <div class="sbx-entity-box">
            <div class="sbx-entity-name">Simulated ServiceResponse</div>
            <div class="sbx-note">
              No command has been executed yet in this session. Enter optional JSON variables (e.g. <code>{"target": "office"}</code>) in the card and click <strong>Run</strong> to inspect the simulated HTTP response payload here.
            </div>
          </div>
        `;
      } else {
        responsePanel.innerHTML = `
          <div class="sbx-entity-box">
            <div class="sbx-entity-head">
              <div class="sbx-entity-name">${escapeSandboxHtml(exec.method)} · ${escapeSandboxHtml(exec.name)}</div>
              <span class="sbx-state-badge">HTTP ${exec.response.status} · ${exec.duration_ms} ms</span>
            </div>
            <div class="sbx-entity-id">${escapeSandboxHtml(exec.action)} (by ${escapeSandboxHtml(exec.user)})</div>
            <div class="sbx-note"><strong>Rendered URL:</strong> <code>${escapeSandboxHtml(exec.rendered_url)}</code></div>
            <div class="sbx-note"><strong>Template Variables:</strong> <code>${escapeSandboxHtml(JSON.stringify(exec.variables))}</code></div>
            <pre class="sbx-code" data-sandbox-role="restless-last-response">${escapeSandboxHtml(JSON.stringify(exec.response, null, 2))}</pre>
          </div>
        `;
      }
    }
  }

  // Wire topbar & tab events
  for (const tabBtn of document.querySelectorAll(".sbx-tab")) {
    tabBtn.addEventListener("click", () => {
      const target = tabBtn.dataset.tab;
      for (const b of document.querySelectorAll(".sbx-tab")) {
        b.setAttribute("aria-selected", String(b === tabBtn));
      }
      for (const p of document.querySelectorAll(".sbx-tab-panel")) {
        p.dataset.active = String(p.dataset.panel === target);
      }
    });
  }

  document.getElementById("sbx-theme-btn")?.addEventListener("click", (ev) => {
    activeTheme = activeTheme === "dark" ? "light" : "dark";
    document.documentElement.dataset.haTheme = activeTheme;
    ev.currentTarget.textContent = `Theme: ${activeTheme === "dark" ? "Dark" : "Light"}`;
    pushHassToMountedElements();
  });

  document.getElementById("sbx-sidebar-btn")?.addEventListener("click", () => {
    const ws = document.getElementById("sbx-workspace");
    if (ws) {
      ws.dataset.sidebar = ws.dataset.sidebar === "closed" ? "open" : "closed";
    }
  });

  document.getElementById("sbx-layout-select")?.addEventListener("change", (ev) => {
    activeLayout = ev.target.value;
    mountStage();
  });

  document.getElementById("sbx-grid-cols")?.addEventListener("input", (ev) => {
    const cols = Number(ev.target.value) || 12;
    const px = Math.round((cols / 12) * 620);
    stagePane?.style.setProperty("--sbx-sections-width", `${px}px`);
    const lbl = document.getElementById("sbx-grid-label");
    if (lbl) lbl.textContent = `Sections Grid: ${cols} / 12 columns (${px}px)`;
  });

  document.getElementById("sbx-user-switcher")?.addEventListener("change", (ev) => {
    activeUserRole = ev.target.value;
    pushLog("Auth Switch", `${getActiveUser().name} (is_admin=${getActiveUser().is_admin})`);
    pushHassToMountedElements();
    if (pyBackend) pyBackend._notifySubscribers();
    renderBackendInspector();
  });

  document.getElementById("sbx-reset-btn")?.addEventListener("click", () => {
    try {
      window.sessionStorage.clear();
      for (const k of Object.keys(window.localStorage)) {
        if (k.includes(slug.replace(/-/g, "_")) || k.includes(slug)) {
          window.localStorage.removeItem(k);
        }
      }
    } catch (_) {}
    statesMap = buildDefaultFakeStates(cfg.extra_entities || {});
    activeCardConfigs = {};
    if (pyBackend) pyBackend.reset();
    pushHassToMountedElements();
    renderEntitiesPanel();
    renderBackendInspector();
    mountStage();
    pushLog("Reset", "Restored default RESTless mock commands & card state");
  });

  window.addEventListener("haptic", (ev) => {
    pushLog("Haptic", String(ev?.detail || "light"));
  });

  window.__FORGE_SANDBOX__ = {
    ready: false,
    mode: cfg.target_type,
    slug,
    domain,
    cardEl: null,
    hass: currentHass,
    pyBackend,
    callLog,
    setEntityState: mutateEntityState,
    switchUser(role) {
      activeUserRole = role === "member" ? "member" : "admin";
      const sel = document.getElementById("sbx-user-switcher");
      if (sel) sel.value = activeUserRole;
      pushHassToMountedElements();
      if (pyBackend) pyBackend._notifySubscribers();
      renderBackendInspector();
    },
    switchTheme(theme) {
      activeTheme = theme === "light" ? "light" : "dark";
      document.documentElement.dataset.haTheme = activeTheme;
      pushHassToMountedElements();
    },
    switchLayout(layout) {
      activeLayout = layout;
      mountStage();
    },
  };

  renderEntitiesPanel();
  renderBackendInspector();
  mountStage();
  window.__FORGE_SANDBOX__.ready = true;
  document.body.dataset.sandboxReady = "true";
}

bootstrapSandbox().catch((err) => {
  console.error("[forge-ha-sandbox] Failed to initialize sandbox:", err);
  const banner = document.getElementById("sbx-error-banner");
  if (banner) {
    banner.style.display = "block";
    banner.textContent = `Sandbox initialization error: ${err?.message || err}`;
  }
  document.body.dataset.sandboxError = String(err?.message || err);
});
