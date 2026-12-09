# RESTless Commands

[![HACS Custom](https://img.shields.io/badge/HACS-Pending%20Approval%20(Custom%20Repo)-f59e0b.svg?style=flat-square)](https://www.hacs.xyz/)
[![Live Sandbox](https://img.shields.io/badge/Live%20Sandbox-GitHub%20Pages-0ea5e9.svg?style=flat-square)](https://neural-tinker.github.io/rest-less/)
[![Zero Helpers](https://img.shields.io/badge/Home%20Assistant-Zero%20Helpers-18BCF2.svg?style=flat-square)](https://www.home-assistant.io/)
[![Version](https://img.shields.io/badge/version-v1.0.2-10b981.svg?style=flat-square)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

UI-managed outbound REST command console with live diagnostics and template variable triggers.

![RESTless Commands Feature Story](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/rest-less-story.gif)

> **Try It Live in Your Browser (No Install Required):** Open the [**Interactive GitHub Pages Sandbox**](https://neural-tinker.github.io/rest-less/) to test **RESTless Commands**, Admin vs. Non-Admin household user roles, simulated Python WebSocket/service calls, Light/Dark themes, and 5 simulated Home Assistant entity domains right in your browser.
>
> **Full Live-Action Walkthrough Video:** Watch simulated clicks, live edits, and interactive state transitions in [`rest-less-story.mp4`](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/rest-less-story.mp4).

---

## Highlights

- **Real-Time Multi-User Sync (Admin & Non-Admin):** Lightweight `rest_less` custom integration persists shared data in `<config>/.storage/rest_less` so normal non-admin household members sync in real time without Administrator privileges or external `input_*` helpers.
- **Automatic Card Registration & Local Brand Icon:** Adding the integration automatically serves and registers `/rest_less_static/rest-less.js` in Lovelace Dashboard Resources (`lovelace/resources`)—appearing immediately in **Add Card** without manual resource setup—and displays a native brand icon in **Settings -> Devices & Services**.
- **Native Edit Mode + Live Settings Gear:** Configure from Home Assistant's visual card editor **or** tune live at 60fps from wall tablets and Companion Apps via the corner **Settings Gear** drawer.
- **Clean Uninstall:** Deleting **RESTless Commands** in **Settings -> Devices & Services** automatically removes its Lovelace Dashboard Resource, `<config>/.storage/rest_less`, and any `<config>/.storage/rest_less_media/` uploads.

---

## 5-Part Feature Story

### 1. Hub Ready & 3 Creation Workflows

Zero-YAML onboarding inside Home Assistant Devices & Services with Manual Builder, pure-Python cURL import, and read-only legacy YAML migration.

![Hub Ready & 3 Creation Workflows](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/01-hub-onboarding-overview.png)

### 2. Live Command Console & Template Variables

Inspect semantic HTTP method and status badges, pass Jinja2 template variables as JSON, and monitor latency and diagnostics in real time.

![Live Command Console & Template Variables](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/02-command-console-trigger.png)

### 3. Real-Time Search Filter & Compact Density

Filter outbound actions instantaneously by name, HTTP method, or slug and switch to compact row density for dense wall-panel dashboards.

![Real-Time Search Filter & Compact Density](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/03-filter-and-compact-density.png)

### 4. Live Settings Gear & Shared Visual Editor

Open the Shadow DOM Settings Drawer in View Mode to toggle Admin Control Lock, density, diagnostics, and fixed height without leaving the dashboard.

![Live Settings Gear & Shared Visual Editor](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/04-live-settings-drawer.png)

### 5. Full-Screen Panel & Google Cast Console

Expands edge-to-edge on Home Assistant Panel views, Companion Apps, and Google Cast displays while preserving native theme tokens.

![Full-Screen Panel & Google Cast Console](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/05-fullscreen-panel-cast.png)

---

## Installation

### Option 1: Manual Installation

1. Copy `custom_components/rest_less/` from the [latest release](https://github.com/neural-tinker/rest-less/releases/latest) into `<config>/custom_components/rest_less/`.
2. **Restart Home Assistant**.
3. Complete the **Important — Add the Integration** step below.

### Option 2: HACS / Home Assistant Marketplace — Custom Repository *(Pending Default Catalog Approval)*

> **Note:** Built-in catalog search in HACS / Home Assistant Marketplace is currently **pending [`hacs/default`](https://github.com/hacs/default) review**. Until merged into the default catalog, add this repository as a Custom Repository:

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=neural-tinker&repository=rest-less&category=integration)

1. Open **HACS** (or **Settings → Marketplace** on Home Assistant `2026.11+`).
2. Open **⋮ (top right) → Custom repositories**, paste `https://github.com/neural-tinker/rest-less`, select category **Integration**, and click **Add**.
3. Select **RESTless Commands**, click **Download**, and **restart Home Assistant**.
4. Complete the **Important — Add the Integration** step below.

#### <span style="color: #dc2626;">🔴 Important — Required Final Step: Add the Integration!</span>

![Important](https://img.shields.io/badge/IMPORTANT-You%20MUST%20Add%20the%20Integration%20After%20Restarting-dc2626?style=flat-square)

> [!CAUTION]
> **Downloading via HACS or copying files into `custom_components/` only places the files on disk—the custom card will NOT appear until you add the integration!**
> After restarting Home Assistant, go to **Settings → Devices & Services → + Add Integration**, search for **RESTless Commands**, and click **Submit** (or click the button below). Adding the integration starts the backend and automatically registers `/rest_less_static/rest-less.js?v=1.0.2` in Lovelace Dashboard Resources.

[![Open your Home Assistant instance and start setting up a new integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=rest_less)

---

## Quick Start

Add **RESTless Commands** directly from the Home Assistant **Add Card** picker, or use minimal YAML:

```yaml
type: custom:rest-less
```

---

## Configuration Options

Every card display setting can be adjusted visually in **Edit Mode**, live via the corner **Settings Gear** drawer, or in YAML:

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `card_id` | `string` | Auto-generated | Unique card instance ID used for per-card Live Settings Gear overrides (`localStorage` + `frontend/set_user_data`). |
| `admin_control_only` | `boolean` | `false` | Visible only to HA Admins; restricts dashboard command triggers to Home Assistant Administrators. |
| `title` | `string` | `"RESTless Commands"` | Header title displayed on the card. |
| `show_header` | `boolean` | `true` | Show or hide the card title header. |
| `height_mode` | `string` | `"auto"` | `"auto"` (full-screen on Panel & Cast), `"fullscreen"`, or `"fixed"`. |
| `card_height` | `number` | `460` | Fixed card height in pixels (`260`–`800`, step `20`). |
| `compact_density` | `boolean` | `false` | Reduce padding between command rows for dense dashboards. |
| `show_disabled` | `boolean` | `true` | Show disabled commands (badged `Disabled`) in the list. |
| `show_variables_input` | `boolean` | `true` | Display inline JSON template variable input on enabled commands. |
| `show_diagnostics` | `boolean` | `true` | Show HTTP status chip, latency (`ms`), timestamp, and scrubbed error banners. |

---

## Troubleshooting

1. **Can't see `RESTless Commands` in the "Add Card" picker (or seeing `"Custom element doesn't exist: rest-less"` )?**
   - **You likely forgot to add the integration after restarting!** Installing via HACS or copying `<config>/custom_components/rest_less/` does **not** activate the card by itself. Go to **Settings → Devices & Services → + Add Integration**, search for **RESTless Commands**, and click **Submit**. *(Do not manually add `/local/...` dashboard resources—activating the integration serves and registers `/rest_less_static/rest-less.js` automatically.)*

2. **`RESTless Commands` doesn't appear when searching in `Settings → Devices & Services → + Add Integration`?**
   - **Did you do a full Home Assistant restart?** Go to **Developer Tools → YAML → Restart → Restart Home Assistant** (a *Quick Reload* will not discover new `custom_components/`).
   - **Refresh your browser's cached integration list:** Hard-refresh the **Devices & Services** page (`Ctrl+Shift+R` on Windows/Linux or `Cmd+Shift+R` on macOS).
   - **Check manual folder path & naming:** Confirm `manifest.json` sits directly at `<config>/custom_components/rest_less/manifest.json` (using underscores `rest_less`, not nested inside an extra subfolder).

3. **Home Assistant Companion App (iOS / Android) or wall tablet still shows `"Custom element doesn't exist"` or an older version after installing/updating?**
   - Mobile WebViews aggressively cache frontend JS modules. In the Companion App, open **Settings → Companion App → Troubleshooting → Reset Frontend Cache** (or force-close and reopen the app). On desktop browsers, press `Ctrl+Shift+R` / `Cmd+Shift+R`.

4. **Using YAML-mode Lovelace dashboards (`lovelace: mode: yaml`)?**
   - First confirm **RESTless Commands** is added under **Settings → Devices & Services**. The integration calls `add_extra_js_url` automatically for YAML mode, but if your setup requires explicit `resources:` entries in `configuration.yaml`, add:
     ```yaml
     url: /rest_less_static/rest-less.js
     type: module
     ```

5. **Removed the files in HACS or `custom_components/` first, and now see a `404` console error for `/rest_less_static/rest-less.js`?**
   - Deleting the integration entry in **Settings → Devices & Services → RESTless Commands → ⋮ → Delete** *before* uninstalling the files automatically removes the Lovelace resource. If you already deleted the files first, open **Settings → Dashboards → ⋮ (top right) → Resources** and delete the leftover `/rest_less_static/rest-less.js` entry.

---

## Uninstalling

1. Remove any `custom:rest-less` cards from your dashboards.
2. Go to **Settings → Devices & Services → RESTless Commands → ⋮ → Delete** (automatically cleans up the Lovelace Dashboard Resource, `<config>/.storage/rest_less`, and `<config>/.storage/rest_less_media/`).
3. Remove **RESTless Commands** in HACS / Marketplace (or delete `<config>/custom_components/rest_less/`) and restart Home Assistant.

---

## License

Released under the [MIT License](./LICENSE).
