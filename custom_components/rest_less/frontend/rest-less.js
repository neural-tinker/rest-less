/*!
 * RESTless Commands (rest-less)
 * @version 1.0.4
 * @author neural-tinker
 * @license MIT
 * Copyright (c) 2026 neural-tinker
 * Bundled Lovelace card module for Home Assistant custom integration (HACS & HA Marketplace).
 */

const CARD_TAG = "rest-less";
const EDITOR_TAG = `${CARD_TAG}-editor`;
const INTEGRATION_DOMAIN = "rest_less";
const CARD_TITLE = "RESTless Commands";
const CARD_VERSION = "1.0.4";
const CARD_DESCRIPTION =
  "UI-managed outbound REST command console with live diagnostics and template variable triggers.";
const CARD_PREFIX = "rest_less";
const STORAGE_PREFIX = "rest_less_card";
const ASSET_BASE_URL = `/${INTEGRATION_DOMAIN}_static/assets`;
const SAVE_DEBOUNCE_MS = 400;

const INLINE_ASSETS = Object.freeze({});

const DEFAULT_CONFIG = Object.freeze({
  type: `custom:${CARD_TAG}`,
  card_id: null,
  admin_lock: true,
  title: "RESTless Commands",
  show_header: true,
  haptics: true,
  height_mode: "auto",
  card_height: 460,
  compact_density: false,
  show_disabled: true,
  show_variables_input: true,
  show_diagnostics: true,
  admin_control_only: false,
  allow_local_file_bodies: false,
});

const EDITOR_SCHEMA = Object.freeze([
  {
    key: "admin_control_only",
    label: "Restrict Command Triggers to Admins",
    type: "boolean",
    adminOnly: true,
  },
  {
    key: "allow_local_file_bodies",
    label: "Allow Local File Bodies (rest_less_files)",
    type: "boolean",
    adminOnly: true,
  },
  {
    key: "title",
    label: "Card Title",
    type: "text",
    placeholder: "RESTless Commands",
  },
  {
    key: "show_header",
    label: "Show Card Header",
    type: "boolean",
  },
  {
    key: "haptics",
    label: "Haptic Feedback",
    type: "boolean",
  },
  {
    key: "height_mode",
    label: "Card Height Mode",
    type: "select",
    options: [
      { value: "auto", label: "Auto (Full-Screen on Panel & Cast)" },
      { value: "fullscreen", label: "Always Full-Screen Height" },
      { value: "fixed", label: "Always Fixed Height" },
    ],
  },
  {
    key: "card_height",
    label: "Fixed Card Height",
    type: "range",
    min: 260,
    max: 800,
    step: 20,
    unit: "px",
  },
  {
    key: "compact_density",
    label: "Compact Row Density",
    type: "boolean",
  },
  {
    key: "show_disabled",
    label: "Show Disabled Commands",
    type: "boolean",
  },
  {
    key: "show_variables_input",
    label: "Show Template Variables JSON Input",
    type: "boolean",
  },
  {
    key: "show_diagnostics",
    label: "Show Last Status & Duration Diagnostics",
    type: "boolean",
  },
]);

const USER_SPECIFIC_KEYS = Object.freeze(
  new Set(
    EDITOR_SCHEMA.filter((field) => field && field.scope === "user" && field.key).map(
      (field) => field.key
    )
  )
);
const HAS_USER_SPECIFIC_SETTINGS = USER_SPECIFIC_KEYS.size > 0;

/* -------------------------------------------------------------------------- */
/* Utility Helpers                                                            */
/* -------------------------------------------------------------------------- */

function deepClone(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch (_) {
      // Fallback to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function generateUniqueCardId() {
  return `${CARD_PREFIX}_${Math.random().toString(36).slice(2, 9)}`;
}

function getStorageKey(cardId) {
  return `${STORAGE_PREFIX}_${cardId || "default"}`;
}

function getAdminLockStorageKey(cardId) {
  return `${STORAGE_PREFIX}_lock_${cardId || "default"}`;
}

function computeConfigSignature(config) {
  if (!config || typeof config !== "object") return "";
  const normalized = {
    ...deepClone(DEFAULT_CONFIG),
    ...deepClone(config),
    type: `custom:${CARD_TAG}`,
    card_id: config.card_id || "default",
  };
  const sorted = {};
  for (const key of Object.keys(normalized).sort()) {
    sorted[key] = normalized[key];
  }
  return JSON.stringify(sorted);
}

function parseOverrideEnvelope(rawEntry, expectedBaseSig = null) {
  if (!rawEntry || typeof rawEntry !== "object") return null;
  if (rawEntry.config && typeof rawEntry.config === "object") {
    if (
      expectedBaseSig &&
      typeof rawEntry.base_sig === "string" &&
      rawEntry.base_sig.length > 0 &&
      rawEntry.base_sig !== expectedBaseSig
    ) {
      return null;
    }
    return {
      base_sig: typeof rawEntry.base_sig === "string" ? rawEntry.base_sig : "",
      updated_at: Number(rawEntry.updated_at) || 0,
      config: deepClone(rawEntry.config),
    };
  }
  return {
    base_sig: "",
    updated_at: 0,
    config: deepClone(rawEntry),
  };
}

function readLocalConfigOverride(cardId, expectedBaseSig = null) {
  try {
    const key = getStorageKey(cardId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const envelope = parseOverrideEnvelope(parsed, expectedBaseSig);
    if (!envelope && parsed && typeof parsed === "object" && parsed.base_sig) {
      window.localStorage.removeItem(key);
    }
    return envelope;
  } catch (_) {
    return null;
  }
}

function writeLocalConfigOverride(cardId, config, baseSig = "", updatedAt = Date.now()) {
  const envelope = {
    base_sig: baseSig || "",
    updated_at: Number(updatedAt) || Date.now(),
    config: deepClone(config),
  };
  try {
    window.localStorage.setItem(getStorageKey(cardId), JSON.stringify(envelope));
  } catch (_) {
    // Ignore storage quota errors
  }
  return envelope;
}

function clearLocalConfigOverride(cardId) {
  try {
    window.localStorage.removeItem(getStorageKey(cardId));
  } catch (_) {
    // Ignore storage errors
  }
}

function readLocalAdminLockOverride(cardId, expectedBaseSig = null) {
  try {
    const key = getAdminLockStorageKey(cardId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.admin_lock !== "boolean") {
      return null;
    }
    if (
      expectedBaseSig &&
      typeof parsed.base_sig === "string" &&
      parsed.base_sig.length > 0 &&
      parsed.base_sig !== expectedBaseSig
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    return {
      base_sig: typeof parsed.base_sig === "string" ? parsed.base_sig : "",
      updated_at: Number(parsed.updated_at) || 0,
      admin_lock: Boolean(parsed.admin_lock),
    };
  } catch (_) {
    return null;
  }
}

function writeLocalAdminLockOverride(cardId, adminLock, baseSig = "", updatedAt = Date.now()) {
  const envelope = {
    base_sig: baseSig || "",
    updated_at: Number(updatedAt) || Date.now(),
    admin_lock: Boolean(adminLock),
  };
  try {
    window.localStorage.setItem(getAdminLockStorageKey(cardId), JSON.stringify(envelope));
  } catch (_) {
    // Ignore storage quota errors
  }
  return envelope;
}

function clearLocalAdminLockOverride(cardId) {
  try {
    window.localStorage.removeItem(getAdminLockStorageKey(cardId));
  } catch (_) {
    // Ignore storage errors
  }
}

function sanitizeOverrideForCaller(candidateConfig, isLocked, isAdmin) {
  if (!candidateConfig || typeof candidateConfig !== "object") return {};
  if (isAdmin) {
    return deepClone(candidateConfig);
  }
  if (!isLocked) {
    const allowedUnlocked = deepClone(candidateConfig);
    delete allowedUnlocked.admin_lock;
    delete allowedUnlocked.admin_control_only;
    delete allowedUnlocked.allow_local_file_bodies;
    return allowedUnlocked;
  }
  const filtered = {};
  for (const key of USER_SPECIFIC_KEYS) {
    if (Object.prototype.hasOwnProperty.call(candidateConfig, key)) {
      filtered[key] = deepClone(candidateConfig[key]);
    }
  }
  return filtered;
}

async function clearUserConfigOverride(hass, cardId) {
  clearLocalConfigOverride(cardId);
  clearLocalAdminLockOverride(cardId);
  if (hass && typeof hass.callWS === "function") {
    try {
      await hass.callWS({
        type: "frontend/set_user_data",
        key: getStorageKey(cardId),
        value: null,
      });
    } catch (_) {
      // Ignore if offline or Cast session
    }
  }
}

const VALID_HAPTIC_TYPES = Object.freeze(
  new Set(["light", "medium", "heavy", "selection", "success", "warning", "failure"])
);
const HAPTIC_SELECTION_THROTTLE_MS = 50;
const HAPTIC_PENDING_DEFAULT_TTL_MS = 8000;

function isHapticTargetDisabled(el) {
  if (!el || typeof el !== "object") return true;
  if (el.disabled === true) return true;
  if (typeof el.matches === "function" && el.matches(":disabled")) return true;
  if (typeof el.getAttribute === "function" && el.getAttribute("aria-disabled") === "true") {
    return true;
  }
  if (typeof el.closest === "function" && el.closest("[disabled], [aria-disabled='true']")) {
    return true;
  }
  return false;
}

function dispatchCompanionHaptic(type = "light") {
  if (typeof window === "undefined" || !VALID_HAPTIC_TYPES.has(type)) return;
  window.dispatchEvent(new CustomEvent("haptic", { detail: type }));
}

function resolveAssetUrl(relativePath, hass = null) {
  const clean = String(relativePath || "").replace(/^\/+/, "");
  if (clean && Object.prototype.hasOwnProperty.call(INLINE_ASSETS, clean)) {
    return INLINE_ASSETS[clean];
  }
  if (
    typeof import.meta !== "undefined" &&
    /^https?:/i.test(import.meta.url || "") &&
    /\/(?:hacsfiles|local\/community|[a-z0-9_]+_static)\//i.test(import.meta.url)
  ) {
    const moduleDir = new URL("./", import.meta.url);
    return clean ? new URL(`assets/${clean}`, moduleDir).href : new URL("assets", moduleDir).href;
  }
  const canonicalPath = clean ? `${ASSET_BASE_URL}/${clean}` : ASSET_BASE_URL;
  if (typeof hass?.hassUrl === "function") {
    return hass.hassUrl(canonicalPath);
  }
  if (typeof hass?.auth?.data?.hassUrl === "string") {
    return new URL(canonicalPath, hass.auth.data.hassUrl).href;
  }
  if (typeof import.meta !== "undefined" && /^https?:/i.test(import.meta.url || "")) {
    return new URL(canonicalPath, import.meta.url).href;
  }
  return canonicalPath;
}

function formatMethodTone(method) {
  const upper = String(method || "POST").toUpperCase();
  if (upper === "GET") return "success";
  if (upper === "DELETE") return "error";
  if (upper === "PUT" || upper === "PATCH") return "warning";
  return "info";
}

function formatStatusTone(status) {
  const code = Number(status);
  if (!Number.isFinite(code) || code <= 0) return "neutral";
  if (code >= 200 && code < 300) return "success";
  if (code >= 400 && code < 500) return "warning";
  if (code >= 500) return "error";
  return "info";
}

function formatTimestampShort(isoString) {
  if (!isoString) return "Never triggered";
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return String(isoString);
    return dt.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch (_) {
    return String(isoString);
  }
}

/* -------------------------------------------------------------------------- */
/* Shared Visual Config Editor (`<restless-card-editor>`)                     */
/* -------------------------------------------------------------------------- */

class RestlessCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = deepClone(DEFAULT_CONFIG);
    this._hass = null;
    this._lovelace = null;
    this._rendered = false;
    this._hapticsBound = false;
    this._lastSelectionHaptic = 0;
  }

  connectedCallback() {
    if (this._rendered) {
      this._syncAdminLockVisibility();
    }
  }

  _initHaptics() {
    if (this._hapticsBound || !this.shadowRoot) return;
    this._hapticsBound = true;
    this.shadowRoot.addEventListener(
      "click",
      (e) => {
        if (e.__forgeHapticHandled) return;
        const el = e.composedPath().find((n) => n?.dataset?.haptic);
        if (!el || isHapticTargetDisabled(el)) return;
        e.__forgeHapticHandled = true;
        this._haptic(el.dataset.haptic);
      },
      { capture: true }
    );
  }

  _haptic(type = "light") {
    if (this._config?.haptics === false) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (!VALID_HAPTIC_TYPES.has(type)) return;
    if (type === "selection") {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - (this._lastSelectionHaptic || 0) < HAPTIC_SELECTION_THROTTLE_MS) return;
      this._lastSelectionHaptic = now;
    }
    dispatchCompanionHaptic(type);
  }

  set lovelace(value) {
    this._lovelace = value;
  }

  get lovelace() {
    return this._lovelace;
  }

  set hass(hass) {
    const prevAdmin = this._hass?.user?.is_admin;
    const prevUserId = this._hass?.user?.id;
    this._hass = hass;
    if (this._rendered && (prevAdmin !== hass?.user?.is_admin || prevUserId !== hass?.user?.id)) {
      this._syncAdminLockVisibility();
    }
  }

  get hass() {
    return this._hass;
  }

  setConfig(config) {
    const incoming = deepClone(config || {});
    this._config = {
      ...deepClone(DEFAULT_CONFIG),
      ...incoming,
      type: `custom:${CARD_TAG}`,
      card_id: incoming.card_id || this._config?.card_id || null,
    };

    if (!this._rendered) {
      this._render();
    }
    this._syncControlsFromConfig();
  }

  _isCurrentUserAdmin() {
    if (this._hass && this._hass.user) {
      return this._hass.user.is_admin === true;
    }
    return this.dataset.role !== "live-editor" && this.dataset.liveDrawer !== "true";
  }

  _isVisibleAdminUser() {
    return Boolean(this._hass && this._hass.user && this._hass.user.is_admin === true);
  }

  _isRestrictedNonAdmin() {
    return Boolean(this._config?.admin_lock ?? DEFAULT_CONFIG.admin_lock) && !this._isCurrentUserAdmin();
  }

  _syncAdminLockVisibility() {
    if (!this._rendered || !this.shadowRoot) return;
    const isVisibleAdmin = this._isVisibleAdminUser();
    const isAdmin = this._isCurrentUserAdmin();
    const restrictToUserOnly = this._isRestrictedNonAdmin();

    const adminLockRow = this.shadowRoot.querySelector('[data-role="admin-lock-row"]');
    if (adminLockRow) {
      adminLockRow.hidden = !isVisibleAdmin;
    }

    for (const row of this.shadowRoot.querySelectorAll(".control-row")) {
      const isHubAdminOnly = row.dataset.adminOnly === "true";
      const shouldHide =
        (isHubAdminOnly && !isAdmin) ||
        (restrictToUserOnly && row.dataset.scope !== "user");
      row.hidden = shouldHide;
      row.style.display = shouldHide ? "none" : "";
    }

    const footer = this.shadowRoot.querySelector('[data-role="editor-footer"]');
    if (footer) {
      footer.hidden = restrictToUserOnly;
    }
  }

  _render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          box-sizing: border-box;
          color: var(--primary-text-color, #212121);
          font-family: var(--ha-font-family-body, Roboto, Noto, system-ui, -apple-system, sans-serif);
        }
        ha-icon {
          --mdc-icon-size: 17px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .admin-lock-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 12px;
          margin-bottom: 12px;
          border-radius: 10px;
          border: 1px solid color-mix(in srgb, var(--primary-color, #03a9f4) 40%, var(--divider-color, rgba(0, 0, 0, 0.12)));
          background: var(--secondary-background-color, rgba(3, 169, 244, 0.08));
          background: color-mix(in srgb, var(--primary-color, #03a9f4) 9%, var(--secondary-background-color, #f5f5f5));
        }
        .admin-lock-row[hidden],
        .control-row[hidden],
        .editor-footer[hidden] {
          display: none !important;
        }
        .admin-lock-label {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--primary-text-color, #212121);
          cursor: pointer;
        }
        .admin-lock-label ha-icon {
          color: var(--primary-color, #03a9f4);
        }
        .editor-root {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 4px 0 8px;
        }
        .control-row {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 10px 12px;
          border-radius: 10px;
          background: var(--secondary-background-color, rgba(0, 0, 0, 0.04));
          border: 1px solid var(--ha-card-border-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
        }
        .control-row.inline {
          flex-direction: row;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .control-row.admin-highlight {
          border-color: color-mix(in srgb, var(--primary-color, #03a9f4) 40%, var(--divider-color, rgba(0, 0, 0, 0.12)));
        }
        .control-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--primary-text-color, #212121);
        }
        .value-badge {
          font-variant-numeric: tabular-nums;
          font-size: 12px;
          font-weight: 600;
          padding: 2px 8px;
          border-radius: 999px;
          background: var(--secondary-background-color, rgba(3, 169, 244, 0.14));
          background: color-mix(in srgb, var(--primary-color, #03a9f4) 15%, transparent);
          color: var(--primary-color, #03a9f4);
        }
        input[type="text"],
        select {
          width: 100%;
          box-sizing: border-box;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--input-idle-line-color, var(--divider-color, rgba(0, 0, 0, 0.22)));
          background: var(--ha-card-background, var(--card-background-color, #ffffff));
          color: var(--primary-text-color, #212121);
          font-size: 13px;
          outline: none;
        }
        input[type="text"]:focus,
        select:focus {
          border-color: var(--primary-color, #03a9f4);
        }
        input[type="text"]:focus-visible,
        select:focus-visible,
        input[type="range"]:focus-visible,
        input[type="checkbox"]:focus-visible,
        .reset-btn:focus-visible {
          outline: 2px solid var(--primary-color, #03a9f4);
          outline-offset: 2px;
        }
        input[type="range"] {
          width: 100%;
          accent-color: var(--primary-color, #03a9f4);
          cursor: pointer;
        }
        input[type="checkbox"] {
          width: 18px;
          height: 18px;
          accent-color: var(--primary-color, #03a9f4);
          cursor: pointer;
          flex-shrink: 0;
        }
        .editor-footer {
          display: flex;
          justify-content: flex-end;
          padding-top: 8px;
          border-top: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
        }
        .reset-btn {
          appearance: none;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          border: 1px solid var(--error-color, #db4437);
          border-color: color-mix(in srgb, var(--error-color, #db4437) 45%, transparent);
          background: rgba(219, 68, 55, 0.1);
          background: color-mix(in srgb, var(--error-color, #db4437) 10%, transparent);
          color: var(--error-color, #db4437);
          border-radius: 8px;
          padding: 7px 12px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.15s ease, border-color 0.15s ease;
        }
        .reset-btn:hover {
          background: rgba(219, 68, 55, 0.18);
          background: color-mix(in srgb, var(--error-color, #db4437) 18%, transparent);
        }
      </style>
      <div class="admin-lock-row" data-role="admin-lock-row" hidden>
        <label
          class="admin-lock-label"
          for="ctrl-admin_lock"
          title="When checked, card settings are locked to Home Assistant Administrators and the Settings Gear hides for non-admin users"
        >
          <ha-icon icon="mdi:shield-lock-outline" aria-hidden="true"></ha-icon>
          <span>Admin Lock</span>
        </label>
        <input
          type="checkbox"
          id="ctrl-admin_lock"
          data-key="admin_lock"
          data-role="admin-lock"
          data-haptic="light"
          aria-label="Admin Lock"
        />
      </div>
      <div class="editor-root" data-role="editor-controls"></div>
      <div class="editor-footer" data-role="editor-footer">
        <button
          type="button"
          class="reset-btn"
          data-role="reset-defaults"
          data-haptic="heavy"
          title="Reset card settings to defaults"
        >
          <ha-icon icon="mdi:restore" aria-hidden="true"></ha-icon>
          <span>Reset to Defaults</span>
        </button>
      </div>
    `;

    this._initHaptics();

    const adminLockInput = this.shadowRoot.querySelector('[data-role="admin-lock"]');
    adminLockInput.addEventListener("change", () => {
      if (!this._isCurrentUserAdmin()) {
        adminLockInput.checked = Boolean(this._config?.admin_lock ?? DEFAULT_CONFIG.admin_lock);
        return;
      }
      this._updateField("admin_lock", adminLockInput.checked);
    });

    const container = this.shadowRoot.querySelector('[data-role="editor-controls"]');

    for (const field of EDITOR_SCHEMA) {
      const row = document.createElement("div");
      const classes = [field.type === "boolean" ? "control-row inline" : "control-row"];
      row.dataset.scope = field.scope === "user" ? "user" : "card";
      if (field.adminOnly) {
        classes.push("admin-highlight");
        row.dataset.adminOnly = "true";
      }
      row.className = classes.join(" ");

      if (field.type === "boolean") {
        const label = document.createElement("label");
        label.className = "control-header";
        label.setAttribute("for", `ctrl-${field.key}`);
        label.textContent = field.label;

        const input = document.createElement("input");
        input.type = "checkbox";
        input.id = `ctrl-${field.key}`;
        input.dataset.key = field.key;
        if (field.key !== "haptics") {
          input.dataset.haptic = "light";
        }
        input.addEventListener("change", () => {
          this._updateField(field.key, input.checked);
          if (field.key === "haptics" && input.checked) {
            this._haptic("light");
          }
        });

        row.append(label, input);
      } else if (field.type === "range") {
        const header = document.createElement("div");
        header.className = "control-header";

        const label = document.createElement("label");
        label.setAttribute("for", `ctrl-${field.key}`);
        label.textContent = field.label;

        const badge = document.createElement("span");
        badge.className = "value-badge";
        badge.dataset.badgeFor = field.key;

        header.append(label, badge);

        const input = document.createElement("input");
        input.type = "range";
        input.id = `ctrl-${field.key}`;
        input.dataset.key = field.key;
        input.min = String(field.min ?? 0);
        input.max = String(field.max ?? 100);
        input.step = String(field.step ?? 1);
        input.addEventListener("input", () => {
          const numericVal = Number(input.value);
          badge.textContent = `${numericVal}${field.unit || ""}`;
          if (String(numericVal) !== input.dataset.lastStepVal) {
            input.dataset.lastStepVal = String(numericVal);
            this._haptic("selection");
          }
          this._updateField(field.key, numericVal);
        });

        row.append(header, input);
      } else if (field.type === "select") {
        const header = document.createElement("div");
        header.className = "control-header";
        const label = document.createElement("label");
        label.setAttribute("for", `ctrl-${field.key}`);
        label.textContent = field.label;
        header.append(label);

        const select = document.createElement("select");
        select.id = `ctrl-${field.key}`;
        select.dataset.key = field.key;
        for (const opt of field.options || []) {
          const optionEl = document.createElement("option");
          optionEl.value = opt.value;
          optionEl.textContent = opt.label;
          select.appendChild(optionEl);
        }
        select.addEventListener("change", () => {
          this._haptic("selection");
          this._updateField(field.key, select.value);
        });

        row.append(header, select);
      } else {
        const header = document.createElement("div");
        header.className = "control-header";
        const label = document.createElement("label");
        label.setAttribute("for", `ctrl-${field.key}`);
        label.textContent = field.label;
        header.append(label);

        const input = document.createElement("input");
        input.type = "text";
        input.id = `ctrl-${field.key}`;
        input.dataset.key = field.key;
        input.placeholder = field.placeholder || "";
        input.addEventListener("input", () => {
          this._updateField(field.key, input.value);
        });

        row.append(header, input);
      }

      container.appendChild(row);
    }

    const resetBtn = this.shadowRoot.querySelector('[data-role="reset-defaults"]');
    resetBtn.addEventListener("click", () => {
      this._resetToDefaults();
    });

    this._rendered = true;
    this._syncAdminLockVisibility();
  }

  _syncControlsFromConfig() {
    if (!this._rendered) return;

    const adminLockInput = this.shadowRoot.querySelector('[data-role="admin-lock"]');
    if (adminLockInput) {
      adminLockInput.checked = Boolean(this._config.admin_lock ?? DEFAULT_CONFIG.admin_lock);
    }
    this._syncAdminLockVisibility();

    for (const field of EDITOR_SCHEMA) {
      const control = this.shadowRoot.querySelector(`[data-key="${field.key}"]`);
      if (!control) continue;

      const val = this._config[field.key] ?? DEFAULT_CONFIG[field.key];
      if (field.type === "boolean") {
        control.checked = Boolean(val);
      } else {
        if (this.shadowRoot.activeElement !== control) {
          control.value = String(val ?? "");
        }
        if (field.type === "range") {
          control.dataset.lastStepVal = String(val ?? "");
        }
      }

      const badge = this.shadowRoot.querySelector(`[data-badge-for="${field.key}"]`);
      if (badge) {
        badge.textContent =
          field.type === "range" ? `${val}${field.unit || ""}` : String(val ?? "");
      }
    }
  }

  _updateField(key, value) {
    if (key === "admin_lock" && !this._isCurrentUserAdmin()) {
      return;
    }
    if (
      (key === "admin_control_only" || key === "allow_local_file_bodies") &&
      !this._isCurrentUserAdmin()
    ) {
      return;
    }
    if (this._isRestrictedNonAdmin() && !USER_SPECIFIC_KEYS.has(key)) {
      return;
    }

    const nextConfig = {
      ...deepClone(this._config),
      [key]: value,
      type: `custom:${CARD_TAG}`,
    };
    this._config = nextConfig;
    if (key === "admin_lock") {
      this._syncAdminLockVisibility();
    }

    if (
      (key === "admin_control_only" || key === "allow_local_file_bodies") &&
      this._isCurrentUserAdmin() &&
      this._hass &&
      typeof this._hass.callWS === "function"
    ) {
      const action =
        key === "allow_local_file_bodies"
          ? "set_allow_local_file_bodies"
          : "set_admin_control_only";
      this._hass
        .callWS({
          type: `${INTEGRATION_DOMAIN}/mutate`,
          action,
          payload: { [key]: Boolean(value) },
        })
        .catch(() => {});
    }

    this._emitConfigChanged(nextConfig);
  }

  _resetToDefaults() {
    if (this._isRestrictedNonAdmin()) {
      return;
    }
    const preservedCardId = this._config?.card_id || generateUniqueCardId();
    const resetConfig = {
      ...deepClone(DEFAULT_CONFIG),
      type: `custom:${CARD_TAG}`,
      card_id: preservedCardId,
    };
    this._config = resetConfig;
    this._syncControlsFromConfig();
    this._emitConfigChanged(resetConfig);
  }

  _emitConfigChanged(updatedConfig) {
    if (this.dataset.role !== "live-editor" && this.dataset.liveDrawer !== "true") {
      clearUserConfigOverride(this._hass, updatedConfig.card_id || "default");
    }

    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: deepClone(updatedConfig) },
        bubbles: true,
        composed: true,
      })
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Main Companion Custom Card (`<restless-card>`)                             */
/* -------------------------------------------------------------------------- */

class RestlessCard extends HTMLElement {
  static generateCardId() {
    return generateUniqueCardId();
  }

  static getConfigElement() {
    return document.createElement(EDITOR_TAG);
  }

  static getStubConfig() {
    return {
      ...deepClone(DEFAULT_CONFIG),
      card_id: RestlessCard.generateCardId(),
    };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = deepClone(DEFAULT_CONFIG);
    this._baseConfig = deepClone(DEFAULT_CONFIG);
    this._baseSig = "";
    this._localOverrideUpdatedAt = 0;
    this._hydratedUserDataKey = null;
    this._hydratingUserDataKey = null;
    this._hass = null;
    this._isPanel = false;
    this._editPreview = false;
    this._pickerPreviewMode = false;
    this._drawerOpen = false;
    this._domBuilt = false;
    this._hapticsBound = false;
    this._lastSelectionHaptic = 0;
    this._pendingHaptics = new Map();

    this._backendHydrated = false;
    this._backendCommands = [];
    this._backendSettings = {
      admin_control_only: false,
      allow_local_file_bodies: false,
    };
    this._wsUnsub = null;
    this._wsSubscribing = false;
    this._wsUserKey = null;
    this._lastButtonStatesSig = "";

    this._searchQuery = "";
    this._varsByKey = new Map();
    this._runningKeys = new Set();
    this._inlineFeedbackByKey = new Map();

    this._resizeObserver = null;
    this._saveDebounceTimer = null;
    this._postLayoutTimer = null;
    this._boundWindowResize = () => this._handleViewportEnvironmentChange();
    this._boundKeyDown = (ev) => {
      if (ev.key === "Escape" && this._drawerOpen) {
        this._setDrawerOpen(false);
      }
    };
    this._resolveAssetUrl = (relPath) => resolveAssetUrl(relPath, this._hass);
  }

  _isCurrentUserAdmin() {
    return Boolean(this._hass && this._hass.user && this._hass.user.is_admin === true);
  }

  _resolveEffectiveAdminLock(cardId, inEditDialog = false) {
    if (inEditDialog) {
      return Boolean(this._baseConfig?.admin_lock ?? DEFAULT_CONFIG.admin_lock);
    }
    const lockEnv = readLocalAdminLockOverride(cardId, this._baseSig);
    if (lockEnv) {
      return Boolean(lockEnv.admin_lock);
    }
    return Boolean(this._baseConfig?.admin_lock ?? DEFAULT_CONFIG.admin_lock);
  }

  set isPanel(value) {
    const next = Boolean(value);
    if (this._isPanel !== next) {
      this._isPanel = next;
      if (this.isConnected && !this._pickerPreviewMode) {
        this._applyConfigToView();
      }
    }
  }

  get isPanel() {
    return this._isPanel;
  }

  set preview(value) {
    const next = Boolean(value);
    if (this._editPreview !== next) {
      this._editPreview = next;
      if (this.isConnected && !this._pickerPreviewMode) {
        this._handleViewportEnvironmentChange();
      }
    }
  }

  get preview() {
    return this._editPreview;
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error(`${CARD_TITLE}: Invalid configuration provided.`);
    }

    const clonedIncoming = deepClone(config);
    const resolvedCardId = clonedIncoming.card_id || this._config?.card_id || "default";

    this._baseConfig = {
      ...deepClone(DEFAULT_CONFIG),
      ...clonedIncoming,
      type: `custom:${CARD_TAG}`,
      card_id: resolvedCardId,
    };
    const nextBaseSig = computeConfigSignature(this._baseConfig);
    if (this._baseSig && this._baseSig !== nextBaseSig) {
      this._hydratedUserDataKey = null;
    }
    this._baseSig = nextBaseSig;

    const inEditDialog = this._editPreview || (this.isConnected && this._isInsideEditDialog());
    const effectiveLock = this._resolveEffectiveAdminLock(resolvedCardId, inEditDialog);
    const localEnv = inEditDialog
      ? null
      : readLocalConfigOverride(resolvedCardId, this._baseSig);
    this._localOverrideUpdatedAt = localEnv ? localEnv.updated_at : 0;
    const isAdmin = inEditDialog || this._isCurrentUserAdmin();
    const safeOverride = sanitizeOverrideForCaller(
      localEnv?.config || {},
      effectiveLock,
      isAdmin
    );

    this._config = {
      ...deepClone(this._baseConfig),
      ...safeOverride,
      admin_lock:
        isAdmin && typeof safeOverride.admin_lock === "boolean"
          ? safeOverride.admin_lock
          : effectiveLock,
      type: `custom:${CARD_TAG}`,
      card_id: resolvedCardId,
    };

    if (!this._domBuilt) {
      this._buildShadowDOM();
    }

    if (this.isConnected) {
      this._pickerPreviewMode = this._isInsideCardPicker();
      this.dataset.pickerPreview = String(this._pickerPreviewMode);
      if (this._pickerPreviewMode) {
        this._applyPickerPreviewMode();
      } else {
        this._applyConfigToView();
        this._hydrateUserConfigFromHass();
        this._ensureBackendSubscription();
      }
    }

    const liveEditor = this.shadowRoot?.querySelector('[data-role="live-editor"]');
    if (liveEditor && typeof liveEditor.setConfig === "function") {
      liveEditor.setConfig(this._getLiveEditorSyncedConfig());
    }
  }

  set hass(hass) {
    const prevHass = this._hass;
    this._hass = hass;
    const liveEditor = this.shadowRoot?.querySelector('[data-role="live-editor"]');
    if (liveEditor) {
      liveEditor.hass = hass;
    }
    if (!this.isConnected || this._pickerPreviewMode) {
      return;
    }

    if (!prevHass || prevHass.user?.id !== hass?.user?.id || prevHass.user?.is_admin !== hass?.user?.is_admin) {
      const inEditDialog = this._editPreview || this._isInsideEditDialog();
      const cardId = this._config?.card_id || "default";
      const effectiveLock = this._resolveEffectiveAdminLock(cardId, inEditDialog);
      if (!inEditDialog && effectiveLock && !this._isCurrentUserAdmin()) {
        const localEnv = readLocalConfigOverride(cardId, this._baseSig);
        const safeOverride = sanitizeOverrideForCaller(localEnv?.config || {}, true, false);
        this._config = {
          ...deepClone(this._baseConfig),
          ...safeOverride,
          admin_lock: true,
          type: `custom:${CARD_TAG}`,
          card_id: cardId,
        };
        this._applyConfigToView();
      } else {
        this._syncAdminLockUi();
      }
      this._hydrateUserConfigFromHass();
      this._ensureBackendSubscription();
      this._renderCommandsList();
    } else if (!this._backendHydrated || this._backendCommands.length === 0) {
      // Fallback reference-diffed check of `button.rest_less_*` entities when WS is unavailable or hub has 0 subentries
      const nextBtnSig = this._computeFallbackButtonsSignature(hass);
      if (nextBtnSig !== this._lastButtonStatesSig) {
        this._lastButtonStatesSig = nextBtnSig;
        this._renderCommandsList();
      }
    }

    if (this._domBuilt && String(this._isFullHeightActive()) !== this.dataset.fullscreen) {
      this._handleViewportEnvironmentChange();
    }
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return Math.max(1, Math.round(this._getCardHeight() / 50));
  }

  getGridOptions() {
    return {
      columns: 6,
      min_columns: 3,
      rows: 6,
      min_rows: 4,
    };
  }

  connectedCallback() {
    if (!this._domBuilt) {
      this._buildShadowDOM();
    }

    this._pickerPreviewMode = this._isInsideCardPicker();
    this.dataset.pickerPreview = String(this._pickerPreviewMode);

    if (this._pickerPreviewMode) {
      this._applyPickerPreviewMode();
      return;
    }

    if ((this._editPreview || this._isInsideEditDialog()) && this._baseConfig) {
      this._localOverrideUpdatedAt = 0;
      this._config = deepClone(this._baseConfig);
    }

    this._setupResizeObserver();
    this._applyConfigToView();
    this._hydrateUserConfigFromHass();
    this._ensureBackendSubscription();

    if (typeof window !== "undefined") {
      window.addEventListener("resize", this._boundWindowResize, { passive: true });
      window.addEventListener("keydown", this._boundKeyDown);
      this._postLayoutTimer = setTimeout(() => {
        this._postLayoutTimer = null;
        if (this.isConnected && !this._pickerPreviewMode) {
          this._handleViewportEnvironmentChange();
        }
      }, 120);
    }
  }

  disconnectedCallback() {
    this._teardownBackendSubscription();
    this._pendingHaptics.clear();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this._boundWindowResize);
      window.removeEventListener("keydown", this._boundKeyDown);
    }
    if (this._postLayoutTimer) {
      clearTimeout(this._postLayoutTimer);
      this._postLayoutTimer = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._saveDebounceTimer) {
      clearTimeout(this._saveDebounceTimer);
      this._saveDebounceTimer = null;
      this._persistUserConfigOverride();
    }
  }

  /* -------------- Card Picker, Panel & Google Cast Helpers ----------------- */

  _getCardHeight() {
    const raw = Number(this._config.card_height ?? DEFAULT_CONFIG.card_height);
    if (!Number.isFinite(raw)) return DEFAULT_CONFIG.card_height;
    return Math.min(800, Math.max(260, raw));
  }

  _isInsideCardPicker() {
    let node = this;
    while (node) {
      const tag = node.tagName ? node.tagName.toUpperCase() : "";
      if (tag === "HUI-CARD-PICKER" || tag.endsWith("-CARD-PICKER")) {
        return true;
      }
      const root = typeof node.getRootNode === "function" ? node.getRootNode() : null;
      if (node.parentElement) {
        node = node.parentElement;
      } else if (root && root !== document && root.host) {
        node = root.host;
      } else {
        node = null;
      }
    }
    return false;
  }

  _isInsideEditDialog() {
    let node = this;
    while (node) {
      const tag = node.tagName ? node.tagName.toUpperCase() : "";
      if (tag === "HUI-DIALOG-EDIT-CARD" || tag === "HA-DIALOG" || tag === "HUI-CARD-PREVIEW") {
        return true;
      }
      const root = typeof node.getRootNode === "function" ? node.getRootNode() : null;
      if (node.parentElement) {
        node = node.parentElement;
      } else if (root && root !== document && root.host) {
        node = root.host;
      } else {
        node = null;
      }
    }
    return false;
  }

  _isFullHeightActive() {
    if (this._pickerPreviewMode || this._editPreview || this._isInsideEditDialog()) {
      return false;
    }

    const mode = this._config.height_mode || "auto";
    if (mode === "fullscreen") return true;
    if (mode === "fixed") return false;

    if (this._isPanel || this.hasAttribute("ispanel")) {
      return true;
    }

    let node = this;
    while (node) {
      if (node !== this && node.isPanel === true) {
        return true;
      }
      const tag = node.tagName ? node.tagName.toUpperCase() : "";
      if (tag === "HUI-PANEL-VIEW" || tag === "HC-LOVELACE" || tag === "HC-MAIN") {
        return true;
      }
      const root = typeof node.getRootNode === "function" ? node.getRootNode() : null;
      if (node.parentElement) {
        node = node.parentElement;
      } else if (root && root !== document && root.host) {
        node = root.host;
      } else {
        node = null;
      }
    }

    if (typeof document !== "undefined" && document.querySelector?.("hc-main, hc-lovelace")) {
      return true;
    }

    const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
    if (ua.includes("CrKey") || ua.includes("Fuchsia")) {
      return true;
    }

    return false;
  }

  _applyFullscreenHeight(viewport) {
    const fullHeight = this._isFullHeightActive();
    this.dataset.fullscreen = String(fullHeight);
    if (!viewport) return;

    if (!fullHeight) {
      viewport.style.height = `${this._getCardHeight()}px`;
      return;
    }

    viewport.style.height = "";
    if (this.isConnected && typeof window !== "undefined" && window.innerHeight > 0) {
      const hostRect = this.getBoundingClientRect();
      const pageTop = hostRect.top + (window.scrollY || 0);
      if (hostRect.width > 0 && pageTop >= 0 && pageTop <= 160) {
        const exactH = Math.max(220, Math.floor(window.innerHeight - pageTop));
        viewport.style.height = `${exactH}px`;
      }
    }
  }

  _applyPickerPreviewMode() {
    if (!this._domBuilt) return;
    this.dataset.fullscreen = "false";
    const viewport = this.shadowRoot.querySelector('[data-role="viewport"]');
    if (viewport) {
      viewport.style.height = "180px";
    }
    const pickerTitle = this.shadowRoot.querySelector('[data-role="picker-title"]');
    if (pickerTitle) {
      pickerTitle.textContent = this._config.title || CARD_TITLE;
    }
  }

  _isDrawerFocusedWhileOpen() {
    const drawer = this.shadowRoot?.querySelector('[data-role="settings-drawer"]');
    if (!drawer || drawer.dataset.open !== "true") return false;
    if (typeof drawer.matches === "function" && drawer.matches(":focus-within")) {
      return true;
    }
    const liveEditor = this.shadowRoot?.querySelector('[data-role="live-editor"]');
    return Boolean(liveEditor?.shadowRoot?.activeElement);
  }

  _handleViewportEnvironmentChange() {
    if (!this._domBuilt || this._pickerPreviewMode) return;
    if (this._isDrawerFocusedWhileOpen()) return;
    const viewport = this.shadowRoot?.querySelector('[data-role="viewport"]');
    this._applyFullscreenHeight(viewport);
  }

  _setupResizeObserver() {
    if (this._resizeObserver || typeof ResizeObserver === "undefined") return;
    this._resizeObserver = new ResizeObserver(() => {
      if (this.isConnected && !this._pickerPreviewMode && this._isFullHeightActive()) {
        this._handleViewportEnvironmentChange();
      }
    });
    this._resizeObserver.observe(this);
  }

  /* ------------------ Companion App Haptics (`window` event) --------------- */

  _initHaptics() {
    if (this._hapticsBound || !this.shadowRoot) return;
    this._hapticsBound = true;
    this.shadowRoot.addEventListener(
      "click",
      (e) => {
        if (e.__forgeHapticHandled) return;
        const el = e.composedPath().find((n) => n?.dataset?.haptic);
        if (!el || isHapticTargetDisabled(el)) return;
        e.__forgeHapticHandled = true;
        this._haptic(el.dataset.haptic);
      },
      { capture: true }
    );
  }

  _haptic(type = "light") {
    if (this._config?.haptics === false) return;
    if (this._pickerPreviewMode) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (!VALID_HAPTIC_TYPES.has(type)) return;
    if (type === "selection") {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - (this._lastSelectionHaptic || 0) < HAPTIC_SELECTION_THROTTLE_MS) return;
      this._lastSelectionHaptic = now;
    }
    dispatchCompanionHaptic(type);
  }

  _expectHapticConfirmation(actionKey = "default", ttlMs = HAPTIC_PENDING_DEFAULT_TTL_MS) {
    if (!actionKey || this._config?.haptics === false) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    this._pendingHaptics.set(
      actionKey,
      now + Math.max(250, Number(ttlMs) || HAPTIC_PENDING_DEFAULT_TTL_MS)
    );
  }

  _confirmPendingHaptic(actionKey = "default", type = "success") {
    const expiresAt = this._pendingHaptics.get(actionKey);
    if (!expiresAt) return false;
    this._pendingHaptics.delete(actionKey);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now <= expiresAt) {
      this._haptic(type);
      return true;
    }
    return false;
  }

  /* ------------------- Per-User Live Drawer Persistence -------------------- */

  _scheduleUserConfigSave() {
    if (this._saveDebounceTimer) {
      clearTimeout(this._saveDebounceTimer);
    }
    this._saveDebounceTimer = setTimeout(() => {
      this._saveDebounceTimer = null;
      this._persistUserConfigOverride();
    }, SAVE_DEBOUNCE_MS);
  }

  async _persistUserConfigOverride() {
    const cardId = this._config?.card_id || "default";
    if (!this._hass || typeof this._hass.callWS !== "function") return;
    try {
      await this._hass.callWS({
        type: "frontend/set_user_data",
        key: getStorageKey(cardId),
        value: {
          base_sig: this._baseSig,
          updated_at: this._localOverrideUpdatedAt || Date.now(),
          config: deepClone(this._config),
        },
      });
    } catch (_) {
      // Ignore Cast / offline WS errors
    }
  }

  async _hydrateUserConfigFromHass() {
    if (
      !this.isConnected ||
      this._pickerPreviewMode ||
      this._editPreview ||
      this._isInsideEditDialog() ||
      !this._hass ||
      typeof this._hass.callWS !== "function"
    ) {
      return;
    }

    const cardId = this._config?.card_id || "default";
    const userId = this._hass.user?.id || "anon";
    const dedupeKey = `${userId}|${cardId}|${this._baseSig}`;
    if (this._hydratedUserDataKey === dedupeKey || this._hydratingUserDataKey === dedupeKey) {
      return;
    }

    this._hydratingUserDataKey = dedupeKey;
    try {
      const res = await this._hass.callWS({
        type: "frontend/get_user_data",
        key: getStorageKey(cardId),
      });
      this._hydratedUserDataKey = dedupeKey;
      if (!res || typeof res !== "object" || !Object.prototype.hasOwnProperty.call(res, "value")) {
        return;
      }
      if (!res.value) return;

      const remoteEnv = parseOverrideEnvelope(res.value, this._baseSig);
      if (!remoteEnv) {
        clearUserConfigOverride(this._hass, cardId);
        return;
      }
      if (remoteEnv.updated_at >= this._localOverrideUpdatedAt) {
        const isAdmin = this._isCurrentUserAdmin();
        const effectiveLock = this._resolveEffectiveAdminLock(cardId, false);
        const safeRemote = sanitizeOverrideForCaller(remoteEnv.config, effectiveLock, isAdmin);
        this._localOverrideUpdatedAt = remoteEnv.updated_at;
        this._config = {
          ...deepClone(this._baseConfig),
          ...safeRemote,
          admin_lock:
            isAdmin && typeof safeRemote.admin_lock === "boolean"
              ? safeRemote.admin_lock
              : effectiveLock,
          type: `custom:${CARD_TAG}`,
          card_id: cardId,
        };
        if (isAdmin && typeof safeRemote.admin_lock === "boolean") {
          writeLocalAdminLockOverride(cardId, safeRemote.admin_lock, this._baseSig, remoteEnv.updated_at);
        }
        writeLocalConfigOverride(cardId, this._config, this._baseSig, remoteEnv.updated_at);
        this._applyConfigToView();
        const liveEditor = this.shadowRoot?.querySelector('[data-role="live-editor"]');
        if (liveEditor && typeof liveEditor.setConfig === "function") {
          liveEditor.setConfig(this._getLiveEditorSyncedConfig());
        }
      }
    } catch (_) {
      // Ignore unsupported WS commands on Cast / mock harnesses
    } finally {
      if (this._hydratingUserDataKey === dedupeKey) {
        this._hydratingUserDataKey = null;
      }
    }
  }

  /* ------------------- Integration Backend Synchronization ----------------- */

  _teardownBackendSubscription() {
    if (this._wsUnsub) {
      const unsub = this._wsUnsub;
      this._wsUnsub = null;
      Promise.resolve(typeof unsub === "function" ? unsub() : null).catch(() => {});
    }
    this._wsSubscribing = false;
    this._wsUserKey = null;
  }

  async _ensureBackendSubscription() {
    if (!this.isConnected || this._pickerPreviewMode || !this._hass) return;
    const userKey = `${this._hass.user?.id || "anon"}:${Boolean(this._hass.user?.is_admin)}`;
    if ((this._wsUnsub || this._wsSubscribing) && this._wsUserKey === userKey) {
      return;
    }

    this._teardownBackendSubscription();
    this._wsUserKey = userKey;

    if (typeof this._hass.callWS === "function") {
      try {
        const snapshot = await this._hass.callWS({ type: `${INTEGRATION_DOMAIN}/get_state` });
        this._applyBackendSnapshot(snapshot);
      } catch (_) {
        // Fallback to button entity discovery if integration WS is unavailable
      }
    }

    if (this._hass.connection && typeof this._hass.connection.subscribeMessage === "function") {
      this._wsSubscribing = true;
      try {
        const unsub = await this._hass.connection.subscribeMessage(
          (eventPayload) => {
            this._applyBackendSnapshot(eventPayload);
          },
          { type: `${INTEGRATION_DOMAIN}/subscribe` }
        );
        if (this.isConnected && !this._pickerPreviewMode) {
          this._wsUnsub = unsub;
        } else if (typeof unsub === "function") {
          Promise.resolve(unsub()).catch(() => {});
        }
      } catch (_) {
        // Ignore when running inside static sandbox without subscribeMessage
      } finally {
        this._wsSubscribing = false;
      }
    }
  }

  _getLiveEditorSyncedConfig() {
    if (!this._backendHydrated) {
      return this._config;
    }
    return {
      ...deepClone(this._config),
      admin_control_only: Boolean(this._backendSettings?.admin_control_only),
      allow_local_file_bodies: Boolean(this._backendSettings?.allow_local_file_bodies),
    };
  }

  _applyBackendSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot.commands)) {
      return;
    }
    this._backendHydrated = true;
    this._backendCommands = snapshot.commands;
    if (snapshot.settings && typeof snapshot.settings === "object") {
      this._backendSettings = {
        admin_control_only: Boolean(snapshot.settings.admin_control_only),
        allow_local_file_bodies: Boolean(snapshot.settings.allow_local_file_bodies),
      };
      if (this._drawerOpen && this._domBuilt) {
        const liveEditor = this.shadowRoot?.querySelector('[data-role="live-editor"]');
        if (liveEditor && typeof liveEditor.setConfig === "function") {
          liveEditor.setConfig(this._getLiveEditorSyncedConfig());
        }
      }
    }
    this._renderCommandsList();
  }

  _computeFallbackButtonsSignature(hass) {
    const states = hass?.states || {};
    const parts = [];
    for (const [entId, st] of Object.entries(states)) {
      if (entId.startsWith(`button.${INTEGRATION_DOMAIN}_`)) {
        parts.push(`${entId}:${st?.state}:${st?.last_updated || ""}`);
      }
    }
    return parts.sort().join("|");
  }

  _getEffectiveCommands() {
    if (this._backendHydrated && this._backendCommands.length > 0) {
      return this._backendCommands;
    }
    const states = this._hass?.states || {};
    const fallback = [];
    for (const [entId, st] of Object.entries(states)) {
      if (!entId.startsWith(`button.${INTEGRATION_DOMAIN}_`)) continue;
      const slug = entId.slice(`button.${INTEGRATION_DOMAIN}_`.length);
      const attrs = st?.attributes || {};
      fallback.push({
        subentry_id: entId,
        name: attrs.friendly_name || slug,
        slug,
        action: `${INTEGRATION_DOMAIN}.${slug}`,
        enabled: st?.state !== "unavailable",
        method: String(attrs.method || "POST").toUpperCase(),
        url_display: String(attrs.url_display || ""),
        auth_type: String(attrs.auth_type || "none"),
        auth_header_name: String(attrs.auth_header_name || "X-API-Key"),
        verify_ssl: attrs.verify_ssl !== false,
        timeout: Number(attrs.timeout || 10),
        button_entity_id: entId,
        diagnostics: {
          last_triggered: attrs.last_triggered || null,
          last_status_code: attrs.last_status_code ?? null,
          last_duration_ms: attrs.last_duration_ms ?? null,
          last_error: attrs.last_error || null,
          last_response_preview: null,
        },
      });
    }
    fallback.sort(
      (a, b) => Number(!a.enabled) - Number(!b.enabled) || a.name.localeCompare(b.name)
    );
    return fallback;
  }

  _isTriggerLockedForCurrentUser() {
    const lockActive =
      Boolean(this._backendSettings?.admin_control_only) ||
      Boolean(this._config?.admin_control_only);
    if (!lockActive) return false;
    if (!this._hass || !this._hass.user) return false;
    return this._hass.user.is_admin !== true;
  }

  async _triggerCommand(cmd) {
    const cmdKey = String(cmd.subentry_id || cmd.slug || "");
    if (!cmdKey || this._runningKeys.has(cmdKey)) return;

    let parsedVars = {};
    const rawVars = (this._varsByKey.get(cmdKey) || "").trim();
    if (rawVars) {
      try {
        const candidate = JSON.parse(rawVars);
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
          this._haptic("failure");
          this._inlineFeedbackByKey.set(cmdKey, {
            tone: "error",
            text: "Variables must be a JSON object (e.g. {\"target\": \"office\"}).",
          });
          this._renderCommandsList();
          return;
        }
        parsedVars = candidate;
      } catch (_) {
        this._haptic("failure");
        this._inlineFeedbackByKey.set(cmdKey, {
          tone: "error",
          text: "Invalid JSON in template variables input.",
        });
        this._renderCommandsList();
        return;
      }
    }

    this._inlineFeedbackByKey.delete(cmdKey);
    this._runningKeys.add(cmdKey);
    this._expectHapticConfirmation(cmdKey);
    this._renderCommandsList();

    try {
      if (
        this._backendHydrated &&
        this._backendCommands.length > 0 &&
        typeof this._hass?.callWS === "function"
      ) {
        const res = await this._hass.callWS({
          type: `${INTEGRATION_DOMAIN}/mutate`,
          action: "trigger_command",
          payload: {
            subentry_id: cmd.subentry_id,
            slug: cmd.slug,
            variables: parsedVars,
          },
        });
        if (res?.state) {
          this._applyBackendSnapshot(res.state);
        }
        const status = res?.response?.status;
        if (status !== undefined) {
          this._inlineFeedbackByKey.set(cmdKey, {
            tone: formatStatusTone(status),
            text: `HTTP ${status}`,
          });
          this._confirmPendingHaptic(cmdKey, Number(status) >= 400 ? "failure" : "success");
        } else {
          this._confirmPendingHaptic(cmdKey, "success");
        }
      } else if (typeof this._hass?.callService === "function" && cmd.slug) {
        await this._hass.callService(INTEGRATION_DOMAIN, cmd.slug, parsedVars);
        this._inlineFeedbackByKey.set(cmdKey, {
          tone: "success",
          text: "Triggered",
        });
        this._confirmPendingHaptic(cmdKey, "success");
      }
    } catch (err) {
      this._pendingHaptics.delete(cmdKey);
      this._haptic("failure");
      const msg = err?.message || String(err || "Request failed");
      this._inlineFeedbackByKey.set(cmdKey, {
        tone: "error",
        text: msg.slice(0, 140),
      });
    } finally {
      this._runningKeys.delete(cmdKey);
      this._renderCommandsList();
    }
  }

  /* ------------------------------ DOM & Events ----------------------------- */

  _shouldHideGearForCaller() {
    if (!this._hass) return false;
    const isLocked = Boolean(this._config?.admin_lock ?? DEFAULT_CONFIG.admin_lock);
    const isAdmin = this._isCurrentUserAdmin();
    return isLocked && !isAdmin && !HAS_USER_SPECIFIC_SETTINGS;
  }

  _syncAdminLockUi() {
    if (!this._domBuilt || !this.shadowRoot) return;
    const gearBtn = this.shadowRoot.querySelector('[data-role="settings-gear"]');
    const hideGear = this._shouldHideGearForCaller();
    if (gearBtn) {
      gearBtn.hidden = hideGear;
    }
    if (hideGear && this._drawerOpen) {
      this._setDrawerOpen(false);
    }
    const liveEditor = this.shadowRoot.querySelector('[data-role="live-editor"]');
    if (liveEditor) {
      liveEditor.hass = this._hass;
      if (typeof liveEditor.setConfig === "function") {
        liveEditor.setConfig(this._getLiveEditorSyncedConfig());
      }
    }
  }

  _setDrawerOpen(open) {
    this._drawerOpen = Boolean(open) && !this._shouldHideGearForCaller();
    if (!this._domBuilt) return;

    const drawer = this.shadowRoot.querySelector('[data-role="settings-drawer"]');
    const backdrop = this.shadowRoot.querySelector('[data-role="drawer-backdrop"]');
    const gearBtn = this.shadowRoot.querySelector('[data-role="settings-gear"]');

    if (drawer) drawer.dataset.open = String(this._drawerOpen);
    if (backdrop) backdrop.dataset.open = String(this._drawerOpen);
    if (gearBtn) gearBtn.dataset.active = String(this._drawerOpen);

    if (this._drawerOpen) {
      const slot = this.shadowRoot.querySelector('[data-role="drawer-body"]');
      let editor = slot.querySelector('[data-role="live-editor"]');
      if (!editor) {
        editor = document.createElement(EDITOR_TAG);
        editor.dataset.role = "live-editor";
        editor.dataset.liveDrawer = "true";
        editor.addEventListener("config-changed", (ev) => {
          ev.stopPropagation();
          const updated = ev.detail?.config;
          if (!updated || typeof updated !== "object") return;
          const cardId = this._config?.card_id || updated.card_id || "default";
          const isAdmin = this._isCurrentUserAdmin();
          const currentlyLocked = Boolean(this._config?.admin_lock ?? DEFAULT_CONFIG.admin_lock);

          if (!isAdmin && currentlyLocked) {
            if (!HAS_USER_SPECIFIC_SETTINGS) {
              this._syncAdminLockUi();
              return;
            }
            const allowedUserUpdates = sanitizeOverrideForCaller(updated, true, false);
            this._config = {
              ...deepClone(this._baseConfig || DEFAULT_CONFIG),
              ...allowedUserUpdates,
              admin_lock: true,
              type: `custom:${CARD_TAG}`,
              card_id: cardId,
            };
          } else {
            const safeUpdated = sanitizeOverrideForCaller(updated, currentlyLocked, isAdmin);
            this._config = {
              ...deepClone(DEFAULT_CONFIG),
              ...safeUpdated,
              admin_lock: isAdmin ? Boolean(updated.admin_lock) : currentlyLocked,
              type: `custom:${CARD_TAG}`,
              card_id: cardId,
            };
          }

          const now = Date.now();
          this._localOverrideUpdatedAt = now;
          if (isAdmin) {
            writeLocalAdminLockOverride(
              cardId,
              Boolean(this._config.admin_lock),
              this._baseSig,
              now
            );
          }
          writeLocalConfigOverride(
            cardId,
            this._config,
            this._baseSig,
            now
          );
          this._applyConfigToView();
          this._scheduleUserConfigSave();
        });
        slot.appendChild(editor);
      }
      editor.hass = this._hass;
      editor.setConfig(this._getLiveEditorSyncedConfig());
    }
  }

  _applyConfigToView() {
    if (!this._domBuilt || this._pickerPreviewMode) return;

    this._syncAdminLockUi();

    const viewport = this.shadowRoot.querySelector('[data-role="viewport"]');
    this._applyFullscreenHeight(viewport);

    const header = this.shadowRoot.querySelector('[data-role="card-header"]');
    if (header) {
      header.dataset.hidden = String(this._config.show_header === false);
    }

    const titleEl = this.shadowRoot.querySelector('[data-role="card-title"]');
    if (titleEl) {
      titleEl.textContent = this._config.title || CARD_TITLE;
    }

    this.dataset.compact = String(Boolean(this._config.compact_density));
    this._renderCommandsList();
  }

  _renderCommandsList() {
    if (!this._domBuilt || this._pickerPreviewMode) return;

    const allCommands = this._getEffectiveCommands();
    const showDisabled = this._config.show_disabled !== false;
    const showVars = this._config.show_variables_input !== false;
    const showDiag = this._config.show_diagnostics !== false;
    const query = this._searchQuery.trim().toLowerCase();
    const lockedForUser = this._isTriggerLockedForCurrentUser();

    const activeCount = allCommands.filter((c) => c.enabled !== false).length;
    const summaryPill = this.shadowRoot.querySelector('[data-role="summary-pill"]');
    if (summaryPill) {
      summaryPill.textContent =
        allCommands.length === 0
          ? "Hub Ready"
          : `${activeCount} Active / ${allCommands.length} Total`;
    }

    const filterWrap = this.shadowRoot.querySelector('[data-role="filter-bar"]');
    if (filterWrap) {
      filterWrap.hidden = allCommands.length === 0;
    }

    const emptyView = this.shadowRoot.querySelector('[data-role="empty-state"]');
    const listEl = this.shadowRoot.querySelector('[data-role="commands-list"]');
    if (!listEl || !emptyView) return;

    if (allCommands.length === 0) {
      emptyView.hidden = false;
      listEl.hidden = true;
      listEl.innerHTML = "";
      return;
    }

    const visibleCommands = allCommands.filter((cmd) => {
      if (!showDisabled && cmd.enabled === false) return false;
      if (!query) return true;
      const haystack = `${cmd.name || ""} ${cmd.slug || ""} ${cmd.method || ""} ${cmd.url_display || ""}`.toLowerCase();
      return haystack.includes(query);
    });

    emptyView.hidden = true;
    listEl.hidden = false;

    const existingRows = new Map();
    for (const child of Array.from(listEl.querySelectorAll("[data-cmd-key]"))) {
      existingRows.set(child.dataset.cmdKey, child);
    }

    const desiredKeys = new Set();

    if (visibleCommands.length === 0) {
      for (const node of existingRows.values()) node.remove();
      let noMatch = listEl.querySelector('[data-role="no-filter-match"]');
      if (!noMatch) {
        noMatch = document.createElement("div");
        noMatch.dataset.role = "no-filter-match";
        noMatch.className = "no-match-box";
        listEl.appendChild(noMatch);
      }
      noMatch.textContent = "No commands match your current filter.";
      return;
    }

    const staleNoMatch = listEl.querySelector('[data-role="no-filter-match"]');
    if (staleNoMatch) staleNoMatch.remove();

    for (const cmd of visibleCommands) {
      const cmdKey = String(cmd.subentry_id || cmd.slug);
      desiredKeys.add(cmdKey);

      let row = existingRows.get(cmdKey);
      if (!row) {
        row = this._createCommandRowElement(cmdKey);
      }
      this._updateCommandRowElement(row, cmd, {
        cmdKey,
        showVars,
        showDiag,
        lockedForUser,
      });
      listEl.appendChild(row);
    }

    for (const [oldKey, oldNode] of existingRows.entries()) {
      if (!desiredKeys.has(oldKey)) {
        oldNode.remove();
      }
    }
  }

  _createCommandRowElement(cmdKey) {
    const row = document.createElement("div");
    row.className = "cmd-row";
    row.dataset.cmdKey = cmdKey;
    row.innerHTML = `
      <div class="cmd-top">
        <div class="cmd-meta">
          <div class="cmd-title-line">
            <span class="method-pill" data-part="method"></span>
            <span class="cmd-name" data-part="name"></span>
            <span class="disabled-pill" data-part="disabled" hidden>Disabled</span>
          </div>
          <div class="cmd-sub-line">
            <code class="slug-code" data-part="action"></code>
            <span class="auth-chip" data-part="auth"></span>
          </div>
        </div>
        <button
          type="button"
          class="run-btn"
          data-part="run-btn"
          aria-label="Trigger REST command"
          title="Trigger REST command"
        >
          <ha-icon data-part="run-icon" icon="mdi:play" aria-hidden="true"></ha-icon>
        </button>
      </div>
      <div class="vars-wrap" data-part="vars-wrap">
        <input
          type="text"
          class="vars-input"
          data-part="vars-input"
          aria-label="Template variables JSON"
          placeholder='Template variables JSON (optional), e.g. {"target": "office"}'
        />
      </div>
      <div class="diag-bar" data-part="diag-bar">
        <span class="status-chip" data-part="status-chip"></span>
        <span class="diag-text" data-part="diag-text"></span>
      </div>
      <div class="error-banner" data-part="error-banner" hidden></div>
    `;

    const varsInput = row.querySelector('[data-part="vars-input"]');
    varsInput.value = this._varsByKey.get(cmdKey) || "";
    varsInput.addEventListener("input", () => {
      this._varsByKey.set(cmdKey, varsInput.value);
    });

    const runBtn = row.querySelector('[data-part="run-btn"]');
    runBtn.addEventListener("click", () => {
      if (row._currentCmd) {
        this._triggerCommand(row._currentCmd);
      }
    });

    return row;
  }

  _updateCommandRowElement(row, cmd, opts) {
    row._currentCmd = cmd;
    row.dataset.disabled = String(cmd.enabled === false);

    const methodEl = row.querySelector('[data-part="method"]');
    const methodUpper = String(cmd.method || "POST").toUpperCase();
    methodEl.textContent = methodUpper;
    methodEl.dataset.tone = formatMethodTone(methodUpper);

    const nameEl = row.querySelector('[data-part="name"]');
    const displayName = cmd.name || cmd.slug || "REST command";
    nameEl.textContent = displayName;

    const disabledEl = row.querySelector('[data-part="disabled"]');
    disabledEl.hidden = cmd.enabled !== false;

    const actionEl = row.querySelector('[data-part="action"]');
    actionEl.textContent = cmd.action || `${INTEGRATION_DOMAIN}.${cmd.slug || "command"}`;

    const authEl = row.querySelector('[data-part="auth"]');
    const authLabels = {
      none: "No Auth",
      bearer: "Bearer",
      basic: "Basic Auth",
      api_key: cmd.auth_header_name || "API Key",
    };
    const sslNote = cmd.verify_ssl === false ? " · No-Verify SSL" : "";
    authEl.textContent = `${authLabels[cmd.auth_type] || "No Auth"}${sslNote}`;

    const isRunning = this._runningKeys.has(opts.cmdKey);
    const runBtn = row.querySelector('[data-part="run-btn"]');
    const runIcon = row.querySelector('[data-part="run-icon"]');
    const btnDisabled = isRunning || cmd.enabled === false || opts.lockedForUser;
    runBtn.disabled = btnDisabled;
    if (runIcon) {
      const nextIcon = isRunning
        ? "mdi:timer-sand"
        : opts.lockedForUser
          ? "mdi:lock-outline"
          : "mdi:play";
      runIcon.setAttribute("icon", nextIcon);
    }
    const runLabel = isRunning
      ? `Running ${displayName}...`
      : opts.lockedForUser
        ? `Trigger locked to administrators (${displayName})`
        : cmd.enabled === false
          ? `${displayName} is disabled`
          : `Run ${displayName}`;
    runBtn.setAttribute("aria-label", runLabel);
    runBtn.setAttribute("title", runLabel);

    const varsWrap = row.querySelector('[data-part="vars-wrap"]');
    varsWrap.hidden = !opts.showVars || cmd.enabled === false;
    const varsInput = row.querySelector('[data-part="vars-input"]');
    if (this.shadowRoot.activeElement !== varsInput) {
      const savedVal = this._varsByKey.get(opts.cmdKey) || "";
      if (varsInput.value !== savedVal) {
        varsInput.value = savedVal;
      }
    }

    const diag = cmd.diagnostics || {};
    const diagBar = row.querySelector('[data-part="diag-bar"]');
    diagBar.hidden = !opts.showDiag;

    const statusChip = row.querySelector('[data-part="status-chip"]');
    const diagText = row.querySelector('[data-part="diag-text"]');
    const feedback = this._inlineFeedbackByKey.get(opts.cmdKey);

    if (diag.last_status_code !== null && diag.last_status_code !== undefined) {
      statusChip.hidden = false;
      statusChip.textContent = `HTTP ${diag.last_status_code}`;
      statusChip.dataset.tone = formatStatusTone(diag.last_status_code);
    } else if (diag.last_error) {
      statusChip.hidden = false;
      statusChip.textContent = "ERROR";
      statusChip.dataset.tone = "error";
    } else if (feedback) {
      statusChip.hidden = false;
      statusChip.textContent = feedback.tone === "error" ? "INVALID" : feedback.text;
      statusChip.dataset.tone = feedback.tone;
    } else {
      statusChip.hidden = false;
      statusChip.textContent = "IDLE";
      statusChip.dataset.tone = "neutral";
    }

    const durationPart =
      diag.last_duration_ms !== null && diag.last_duration_ms !== undefined
        ? `${diag.last_duration_ms} ms · `
        : "";
    diagText.textContent = `${durationPart}${formatTimestampShort(diag.last_triggered)}`;

    const errBanner = row.querySelector('[data-part="error-banner"]');
    const errMsg =
      (feedback && feedback.tone === "error" ? feedback.text : "") ||
      diag.last_error ||
      "";
    if (errMsg && opts.showDiag) {
      errBanner.hidden = false;
      errBanner.textContent = errMsg;
    } else {
      errBanner.hidden = true;
      errBanner.textContent = "";
    }
  }

  _buildShadowDOM() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          min-width: 0;
          --rl-primary: var(--primary-color, #03a9f4);
          --rl-on-primary: var(--text-primary-color, #ffffff);
          --rl-bg: var(--ha-card-background, var(--card-background-color, #ffffff));
          --rl-surface: var(--secondary-background-color, #f5f5f5);
          --rl-text: var(--primary-text-color, #212121);
          --rl-muted: var(--secondary-text-color, #727272);
          --rl-disabled: var(--disabled-text-color, #9e9e9e);
          --rl-border: var(--ha-card-border-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
          --rl-icon: var(--state-icon-color, #44739e);
          --rl-success: var(--success-color, #43a047);
          --rl-warning: var(--warning-color, #ffa600);
          --rl-error: var(--error-color, #db4437);
          --rl-info: var(--info-color, #039be5);
          font-family: var(--ha-font-family-body, Roboto, Noto, system-ui, -apple-system, sans-serif);
        }
        ha-icon {
          --mdc-icon-size: 18px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        :host([data-fullscreen="true"]) {
          display: block;
          width: 100%;
          height: 100%;
        }
        ha-card {
          position: relative;
          overflow: hidden;
          min-width: 0;
          min-height: 180px;
          border-radius: var(--ha-card-border-radius, 12px);
          background: var(--rl-bg);
          color: var(--rl-text);
          border: 1px solid var(--rl-border);
          box-sizing: border-box;
        }
        :host([data-fullscreen="true"]) ha-card {
          width: 100%;
          height: 100%;
          border-radius: 0;
          border: none;
          box-shadow: none;
        }
        .viewport {
          position: relative;
          display: flex;
          flex-direction: column;
          width: 100%;
          height: 460px;
          box-sizing: border-box;
          overflow: hidden;
        }
        :host([data-fullscreen="true"]) .viewport {
          width: 100%;
          height: calc(100vh - var(--header-height, 0px));
          height: calc(100dvh - var(--header-height, 0px));
          min-height: 100%;
        }
        :host([data-picker-preview="true"]) .viewport {
          height: 180px !important;
          min-height: 180px;
        }
        :host([data-picker-preview="true"]) .console-shell,
        :host([data-picker-preview="true"]) .settings-gear-btn {
          display: none !important;
        }

        /* Static Card Picker Preview */
        .picker-preview {
          display: none;
          position: absolute;
          inset: 0;
          padding: 14px 16px;
          box-sizing: border-box;
          flex-direction: column;
          justify-content: space-between;
          background: var(--rl-bg);
          color: var(--rl-text);
          pointer-events: none;
        }
        :host([data-picker-preview="true"]) .picker-preview {
          display: flex;
        }
        .picker-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .picker-title-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .picker-icon {
          width: 26px;
          height: 26px;
          border-radius: 7px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: color-mix(in srgb, var(--rl-primary) 15%, transparent);
          color: var(--rl-primary);
          flex-shrink: 0;
        }
        .picker-icon ha-icon {
          --mdc-icon-size: 16px;
        }
        .picker-title {
          font-size: 13px;
          font-weight: 700;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .picker-rows {
          display: flex;
          flex-direction: column;
          gap: 7px;
        }
        .picker-mock-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 7px 10px;
          border-radius: 8px;
          background: var(--rl-surface);
          border: 1px solid var(--rl-border);
          font-size: 11px;
        }
        .picker-mock-left {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          overflow: hidden;
        }
        .picker-mock-slug {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--rl-text);
        }

        /* Main Console Shell */
        .console-shell {
          display: flex;
          flex-direction: column;
          flex: 1 1 auto;
          min-height: 0;
          padding: 14px 16px 14px;
          gap: 12px;
          box-sizing: border-box;
        }
        .card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding-inline-end: 40px;
          min-width: 0;
        }
        .card-header[data-hidden="true"] {
          display: none;
        }
        .header-brand {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .brand-badge {
          width: 34px;
          height: 34px;
          border-radius: 10px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--rl-surface);
          background: color-mix(in srgb, var(--rl-primary) 14%, var(--rl-bg));
          color: var(--rl-primary);
          border: 1px solid color-mix(in srgb, var(--rl-primary) 28%, transparent);
          flex-shrink: 0;
        }
        .brand-badge ha-icon {
          --mdc-icon-size: 19px;
        }
        .header-titles {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .card-title {
          font-size: 15px;
          font-weight: 700;
          color: var(--ha-card-header-color, var(--rl-text));
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .card-subtitle {
          font-size: 11px;
          color: var(--rl-muted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .summary-pill {
          font-size: 11px;
          font-weight: 600;
          padding: 4px 10px;
          border-radius: 999px;
          background: var(--rl-surface);
          background: color-mix(in srgb, var(--rl-primary) 12%, var(--rl-bg));
          color: var(--rl-primary);
          border: 1px solid var(--rl-border);
          white-space: nowrap;
          flex-shrink: 0;
        }
        @media (max-width: 340px) {
          .summary-pill {
            display: none;
          }
        }

        .filter-bar {
          display: flex;
          align-items: center;
        }
        .filter-bar[hidden] {
          display: none !important;
        }
        .filter-input {
          width: 100%;
          box-sizing: border-box;
          padding: 8px 11px;
          border-radius: 9px;
          border: 1px solid var(--rl-border);
          background: var(--rl-surface);
          color: var(--rl-text);
          font-size: 12.5px;
          outline: none;
        }
        .filter-input:focus {
          border-color: var(--rl-primary);
        }
        .filter-input:focus-visible,
        .vars-input:focus-visible,
        .run-btn:focus-visible,
        .manage-link-btn:focus-visible,
        .settings-gear-btn:focus-visible,
        .drawer-close-btn:focus-visible {
          outline: 2px solid var(--rl-primary);
          outline-offset: 2px;
        }

        .scroll-body {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        /* Empty / Ready Onboarding State */
        .empty-state {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 12px;
          flex: 1 1 auto;
          padding: 14px;
          border-radius: 12px;
          background: var(--rl-surface);
          border: 1px solid var(--rl-border);
          box-sizing: border-box;
        }
        .empty-state[hidden] {
          display: none !important;
        }
        .empty-hero {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .empty-heading {
          font-size: 14px;
          font-weight: 700;
          color: var(--rl-text);
        }
        .empty-desc {
          font-size: 12px;
          line-height: 1.45;
          color: var(--rl-muted);
        }
        .flow-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
          gap: 8px;
        }
        .flow-tile {
          padding: 9px 10px;
          border-radius: 9px;
          background: var(--rl-bg);
          border: 1px solid var(--rl-border);
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }
        .flow-tile-title {
          font-size: 11.5px;
          font-weight: 700;
          color: var(--rl-primary);
        }
        .flow-tile-caption {
          font-size: 11px;
          line-height: 1.35;
          color: var(--rl-muted);
        }
        .sample-action {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          padding: 8px 10px;
          border-radius: 8px;
          background: var(--rl-bg);
          border: 1px dashed var(--rl-border);
          font-size: 11.5px;
        }
        .sample-code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          color: var(--rl-text);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .manage-link-btn {
          appearance: none;
          width: 32px;
          height: 32px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid color-mix(in srgb, var(--rl-primary) 40%, transparent);
          background: color-mix(in srgb, var(--rl-primary) 14%, transparent);
          color: var(--rl-primary);
          border-radius: 8px;
          padding: 0;
          cursor: pointer;
          flex-shrink: 0;
          transition: background-color 0.15s ease;
        }
        .manage-link-btn ha-icon {
          --mdc-icon-size: 17px;
        }
        .manage-link-btn:hover {
          background: color-mix(in srgb, var(--rl-primary) 22%, transparent);
        }

        /* Command List & Rows */
        .commands-list {
          display: flex;
          flex-direction: column;
          gap: 9px;
        }
        .commands-list[hidden] {
          display: none !important;
        }
        :host([data-compact="true"]) .commands-list {
          gap: 6px;
        }
        .cmd-row {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 11px 12px;
          border-radius: 10px;
          background: var(--rl-surface);
          border: 1px solid var(--rl-border);
          min-width: 0;
        }
        :host([data-compact="true"]) .cmd-row {
          padding: 8px 10px;
          gap: 6px;
        }
        .cmd-row[data-disabled="true"] {
          opacity: 0.65;
        }
        .cmd-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-width: 0;
        }
        .cmd-meta {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          flex: 1 1 auto;
        }
        .cmd-title-line {
          display: flex;
          align-items: center;
          gap: 7px;
          min-width: 0;
          flex-wrap: wrap;
        }
        .cmd-name {
          font-size: 13.5px;
          font-weight: 600;
          color: var(--rl-text);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .cmd-sub-line {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          flex-wrap: wrap;
        }
        .slug-code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          color: var(--rl-muted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .auth-chip,
        .disabled-pill {
          font-size: 10.5px;
          font-weight: 600;
          padding: 1px 7px;
          border-radius: 999px;
          background: var(--rl-bg);
          border: 1px solid var(--rl-border);
          color: var(--rl-muted);
        }
        .method-pill,
        .status-chip {
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.03em;
          padding: 2px 7px;
          border-radius: 6px;
          text-transform: uppercase;
          flex-shrink: 0;
        }
        .method-pill[data-tone="success"],
        .status-chip[data-tone="success"] {
          background: color-mix(in srgb, var(--rl-success) 16%, transparent);
          color: var(--rl-success);
        }
        .method-pill[data-tone="info"],
        .status-chip[data-tone="info"] {
          background: color-mix(in srgb, var(--rl-info) 16%, transparent);
          color: var(--rl-info);
        }
        .method-pill[data-tone="warning"],
        .status-chip[data-tone="warning"] {
          background: color-mix(in srgb, var(--rl-warning) 18%, transparent);
          color: var(--rl-warning);
        }
        .method-pill[data-tone="error"],
        .status-chip[data-tone="error"] {
          background: color-mix(in srgb, var(--rl-error) 16%, transparent);
          color: var(--rl-error);
        }
        .status-chip[data-tone="neutral"] {
          background: var(--rl-bg);
          color: var(--rl-muted);
          border: 1px solid var(--rl-border);
        }

        .run-btn {
          appearance: none;
          width: 34px;
          height: 34px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: none;
          border-radius: 9px;
          padding: 0;
          background: var(--rl-primary);
          color: var(--rl-on-primary);
          cursor: pointer;
          flex-shrink: 0;
          transition: filter 0.15s ease, opacity 0.15s ease;
        }
        .run-btn ha-icon {
          --mdc-icon-size: 18px;
        }
        .run-btn:hover:not(:disabled) {
          filter: brightness(1.07);
        }
        .run-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .vars-wrap[hidden],
        .diag-bar[hidden],
        .error-banner[hidden] {
          display: none !important;
        }
        .vars-input {
          width: 100%;
          box-sizing: border-box;
          padding: 6px 9px;
          border-radius: 7px;
          border: 1px solid var(--rl-border);
          background: var(--rl-bg);
          color: var(--rl-text);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
          outline: none;
        }
        .vars-input:focus {
          border-color: var(--rl-primary);
        }
        .diag-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .diag-text {
          font-size: 11px;
          color: var(--rl-muted);
          font-variant-numeric: tabular-nums;
        }
        .error-banner {
          padding: 6px 8px;
          border-radius: 7px;
          background: color-mix(in srgb, var(--rl-error) 12%, transparent);
          border: 1px solid color-mix(in srgb, var(--rl-error) 35%, transparent);
          color: var(--rl-error);
          font-size: 11px;
          word-break: break-word;
        }
        .no-match-box {
          padding: 18px;
          text-align: center;
          font-size: 12.5px;
          color: var(--rl-muted);
          border-radius: 10px;
          background: var(--rl-surface);
          border: 1px solid var(--rl-border);
        }

        /* Corner Settings Gear & Live Settings Drawer */
        .settings-gear-btn {
          position: absolute;
          top: 12px;
          inset-inline-end: 12px;
          z-index: 5;
          width: 34px;
          height: 34px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid var(--rl-border);
          border-radius: 50%;
          background: var(--rl-bg);
          background: color-mix(in srgb, var(--rl-bg) 86%, transparent);
          color: var(--rl-muted);
          cursor: pointer;
          opacity: 0.65;
          transition: opacity 0.2s ease, transform 0.2s ease, background-color 0.2s ease, color 0.2s ease;
        }
        .settings-gear-btn[hidden] {
          display: none !important;
        }
        ha-card:hover .settings-gear-btn,
        .settings-gear-btn:focus-visible,
        .settings-gear-btn[data-active="true"] {
          opacity: 1;
          color: var(--rl-text);
          background: var(--rl-surface);
        }
        .settings-gear-btn:hover {
          transform: rotate(24deg);
        }
        .settings-gear-btn ha-icon {
          --mdc-icon-size: 17px;
        }
        .drawer-backdrop {
          position: absolute;
          inset: 0;
          z-index: 10;
          background: rgba(0, 0, 0, 0.42);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.2s ease;
        }
        .drawer-backdrop[data-open="true"] {
          opacity: 1;
          pointer-events: auto;
        }
        .settings-drawer {
          position: absolute;
          top: 0;
          inset-inline-end: -340px;
          bottom: 0;
          z-index: 11;
          width: min(320px, 90%);
          max-height: 100%;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          background: var(--rl-bg);
          color: var(--rl-text);
          border-inline-start: 1px solid var(--rl-border);
          box-shadow: none;
          visibility: hidden;
          pointer-events: none;
          transform: none;
          transition: inset-inline-end 0.22s cubic-bezier(0.16, 1, 0.3, 1), visibility 0s linear 0.22s;
        }
        .settings-drawer[data-open="true"] {
          inset-inline-end: 0;
          transform: none;
          visibility: visible;
          pointer-events: auto;
          box-shadow: -8px 0 24px rgba(0, 0, 0, 0.18);
          transition: inset-inline-end 0.22s cubic-bezier(0.16, 1, 0.3, 1), visibility 0s linear 0s;
        }
        .drawer-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 14px;
          border-bottom: 1px solid var(--rl-border);
        }
        .drawer-title {
          font-size: 14px;
          font-weight: 700;
          color: var(--rl-text);
        }
        .drawer-close-btn {
          appearance: none;
          border: 1px solid var(--rl-border);
          background: var(--rl-surface);
          color: var(--rl-text);
          width: 28px;
          height: 28px;
          border-radius: 7px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          padding: 0;
        }
        .drawer-close-btn ha-icon {
          --mdc-icon-size: 16px;
        }
        .drawer-body {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding: 10px 14px 14px;
        }
      </style>
      <ha-card>
        <div class="viewport" data-role="viewport">
          <div class="picker-preview" data-role="picker-preview" aria-hidden="true">
            <div class="picker-top">
              <div class="picker-title-wrap">
                <span class="picker-icon">
                  <ha-icon icon="mdi:console-network" aria-hidden="true"></ha-icon>
                </span>
                <span class="picker-title" data-role="picker-title">RESTless Commands</span>
              </div>
              <span class="status-chip" data-tone="success">2 Active</span>
            </div>
            <div class="picker-rows">
              <div class="picker-mock-row">
                <div class="picker-mock-left">
                  <span class="method-pill" data-tone="info">POST</span>
                  <span class="picker-mock-slug">rest_less.reboot_gateway</span>
                </div>
                <span class="status-chip" data-tone="success">200 · 14ms</span>
              </div>
              <div class="picker-mock-row">
                <div class="picker-mock-left">
                  <span class="method-pill" data-tone="success">GET</span>
                  <span class="picker-mock-slug">rest_less.ping_webhook</span>
                </div>
                <span class="status-chip" data-tone="success">200 · 9ms</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            class="settings-gear-btn"
            data-role="settings-gear"
            data-haptic="light"
            aria-label="Card Settings"
            title="Card Settings"
          >
            <ha-icon icon="mdi:cog" aria-hidden="true"></ha-icon>
          </button>

          <div class="console-shell">
            <div class="card-header" data-role="card-header">
              <div class="header-brand">
                <span class="brand-badge" aria-hidden="true">
                  <ha-icon icon="mdi:console-network" aria-hidden="true"></ha-icon>
                </span>
                <div class="header-titles">
                  <span class="card-title" data-role="card-title">RESTless Commands</span>
                  <span class="card-subtitle">UI-Managed Outbound HTTP Actions</span>
                </div>
              </div>
              <span class="summary-pill" data-role="summary-pill">Hub Ready</span>
            </div>

            <div class="filter-bar" data-role="filter-bar" hidden>
              <input
                type="text"
                class="filter-input"
                data-role="filter-input"
                aria-label="Filter RESTless commands"
                placeholder="Filter by command name, HTTP method, or slug..."
              />
            </div>

            <div class="scroll-body">
              <div class="empty-state" data-role="empty-state">
                <div class="empty-hero">
                  <div class="empty-heading">RESTless Hub Active — Add Outbound Commands</div>
                  <div class="empty-desc">
                    Create, import, test, and trigger outbound HTTP requests directly from
                    <strong>Settings → Devices &amp; Services → RESTless</strong> without editing
                    <code>configuration.yaml</code> or restarting Home Assistant.
                  </div>
                </div>
                <div class="flow-grid">
                  <div class="flow-tile">
                    <span class="flow-tile-title">1. Manual Builder</span>
                    <span class="flow-tile-caption">Jinja2 URL, headers &amp; JSON body + inline test preview.</span>
                  </div>
                  <div class="flow-tile">
                    <span class="flow-tile-title">2. Import cURL</span>
                    <span class="flow-tile-caption">Paste multi-line cURL with Bearer, Basic auth &amp; flags.</span>
                  </div>
                  <div class="flow-tile">
                    <span class="flow-tile-title">3. Read-Only YAML</span>
                    <span class="flow-tile-caption">Scan legacy <code>rest_command</code> &amp; packages safely.</span>
                  </div>
                </div>
                <div class="sample-action">
                  <code class="sample-code">action: rest_less.&lt;slug&gt;</code>
                  <button
                    type="button"
                    class="manage-link-btn"
                    data-role="open-integrations"
                    data-haptic="light"
                    aria-label="Open RESTless in Devices and Services"
                    title="Open RESTless in Devices & Services"
                  >
                    <ha-icon icon="mdi:open-in-new" aria-hidden="true"></ha-icon>
                  </button>
                </div>
              </div>

              <div class="commands-list" data-role="commands-list" hidden></div>
            </div>
          </div>

          <div class="drawer-backdrop" data-role="drawer-backdrop" data-open="false"></div>
          <aside
            class="settings-drawer"
            data-role="settings-drawer"
            data-open="false"
            aria-label="Card Settings Drawer"
          >
            <div class="drawer-header">
              <span class="drawer-title">Card Settings</span>
              <button
                type="button"
                class="drawer-close-btn"
                data-role="settings-close"
                data-haptic="light"
                aria-label="Close Settings"
                title="Close Settings"
              >
                <ha-icon icon="mdi:close" aria-hidden="true"></ha-icon>
              </button>
            </div>
            <div class="drawer-body" data-role="drawer-body"></div>
          </aside>
        </div>
      </ha-card>
    `;

    this._initHaptics();

    const gearBtn = this.shadowRoot.querySelector('[data-role="settings-gear"]');
    gearBtn.addEventListener("click", () => {
      this._setDrawerOpen(!this._drawerOpen);
    });

    const closeBtn = this.shadowRoot.querySelector('[data-role="settings-close"]');
    closeBtn.addEventListener("click", () => {
      this._setDrawerOpen(false);
    });

    const backdrop = this.shadowRoot.querySelector('[data-role="drawer-backdrop"]');
    backdrop.addEventListener("click", () => {
      this._setDrawerOpen(false);
    });

    const filterInput = this.shadowRoot.querySelector('[data-role="filter-input"]');
    filterInput.addEventListener("input", () => {
      this._searchQuery = filterInput.value || "";
      this._renderCommandsList();
    });

    const manageBtn = this.shadowRoot.querySelector('[data-role="open-integrations"]');
    manageBtn.addEventListener("click", () => {
      if (typeof window !== "undefined" && window.history?.pushState) {
        window.history.pushState(null, "", `/config/integrations/integration/${INTEGRATION_DOMAIN}`);
        window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
      }
    });

    this._domBuilt = true;
  }
}

if (!customElements.get(EDITOR_TAG)) {
  customElements.define(EDITOR_TAG, RestlessCardEditor);
}
if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, RestlessCard);
}

if (typeof window !== "undefined") {
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === CARD_TAG)) {
    window.customCards.push({
      type: CARD_TAG,
      name: CARD_TITLE,
      description: CARD_DESCRIPTION,
      preview: true,
    });
  }
  window.__forgeHaLoggedCards = window.__forgeHaLoggedCards || new Set();
  if (!window.__forgeHaLoggedCards.has(CARD_TAG)) {
    window.__forgeHaLoggedCards.add(CARD_TAG);
    console.info(
      `%c ${CARD_TITLE} %c v${CARD_VERSION} `,
      "background:#03a9f4;color:#ffffff;font-weight:700;padding:2px 6px;border-radius:4px 0 0 4px;",
      "background:#1e293b;color:#f8fafc;font-weight:600;padding:2px 6px;border-radius:0 4px 4px 0;"
    );
  }
}
