# RESTless Commands

[![HACS Default](https://img.shields.io/badge/HACS-Integration-41BDF5.svg?style=flat-square)](https://www.hacs.xyz/)
[![Live Sandbox](https://img.shields.io/badge/Live%20Sandbox-GitHub%20Pages-0ea5e9.svg?style=flat-square)](https://neural-tinker.github.io/rest-less/)
[![Zero Helpers](https://img.shields.io/badge/Home%20Assistant-Zero%20Helpers-18BCF2.svg?style=flat-square)](https://www.home-assistant.io/)
[![Version](https://img.shields.io/badge/version-v1.0.5-10b981.svg?style=flat-square)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

UI-managed outbound REST command console with live diagnostics and template variable triggers.

![RESTless Commands Preview](https://raw.githubusercontent.com/neural-tinker/rest-less/main/dist/rest-less-story.gif)

> **Try It Live in Your Browser (No Install Required):** Open the [**Interactive GitHub Pages Sandbox**](https://neural-tinker.github.io/rest-less/) to test **RESTless Commands**, Admin vs. Non-Admin household user roles, simulated backend interactions, and Light/Dark themes right in your browser.

---

## Installation

### Option 1: HACS / Home Assistant Marketplace (Recommended)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=neural-tinker&repository=rest-less&category=integration)

1. Open **HACS** (or **Settings → Marketplace** on Home Assistant `2026.11+`).
2. Search for **RESTless Commands**, click **Download**, and **restart Home Assistant**.
3. Complete the **Important — Add the Integration** step below.

### Option 2: Manual Installation

1. Copy `custom_components/rest_less/` from the [latest release](https://github.com/neural-tinker/rest-less/releases/latest) into `<config>/custom_components/rest_less/`.
2. **Restart Home Assistant**.
3. Complete the **Important — Add the Integration** step below.

#### <span style="color: #dc2626;">🔴 Important — Required Final Step: Add the Integration!</span>

![Important](https://img.shields.io/badge/IMPORTANT-You%20MUST%20Add%20the%20Integration%20After%20Restarting-dc2626?style=flat-square)

> [!CAUTION]
> **Downloading via HACS or copying files into `custom_components/` only places the files on disk—the custom card will NOT appear until you add the integration!**
> After restarting Home Assistant, go to **Settings → Devices & Services → + Add Integration**, search for **RESTless Commands**, and click **Submit** (or click the button below). Adding the integration starts the backend and automatically registers `/rest_less_static/rest-less.js?v=1.0.5` in Lovelace Dashboard Resources.

[![Open your Home Assistant instance and start setting up a new integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=rest_less)

---

## Usage

### 1. Adding & Managing Commands

Once **RESTless** is added under **Settings → Devices & Services**, open the **RESTless** integration page and click **Add Command** (the subentry `+` button) to choose one of three workflows:

1. **Manual Configuration:**
   - **Name & Slug:** Enter a friendly display name (e.g., `Notify Office`); RESTless automatically generates the action slug (`notify_office` → `rest_less.notify_office`), or you can set a custom lowercase `a-z0-9_` slug.
   - **Request Target & Templates:** Choose the HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`), enter a static or Jinja2-templated **URL** (`http://` or `https://`), optional **Custom Headers** object, **Content-Type** (preset or custom MIME value), and optional **Request Payload**.
   - **Authentication & Transport:** Select `None`, `Bearer Token`, `HTTP Basic Auth`, or `Custom API Key Header` (credentials are stored in `.storage/core.config_entries` and never exposed over WebSocket or entity attributes), toggle **Verify SSL Certificate**, and set **Timeout** (`1`–`120s`, default `10s`).
   - **Inline Test Before Saving:** Check **Run inline test request before saving** to execute the request immediately and preview the HTTP status code, round-trip duration (`ms`), and a 500-character scrubbed response snippet before saving (with an option to step back and adjust fields).
2. **Import from cURL:**
   - Paste a single-line or multi-line (`\`-continued) `curl` command. The built-in pure-Python parser extracts `-X`/`--request`, `-H`/`--header` (auto-mapping `Authorization: Bearer ...` and `Content-Type`), `-u`/`--user` (Basic Auth), `-d`/`--data`/`--data-raw`/`--data-binary` (preserving `@...` file references), `-k`/`--insecure` (`verify_ssl: false`), and `-m`/`--max-time`, then opens the pre-filled configuration form for review.
3. **Read-Only YAML & Packages Import:**
   - Scans top-level `rest_command:` in `configuration.yaml` as well as `homeassistant.packages.<package>.rest_command:` (resolving `!include*` and `!secret` tags without modifying any YAML files on disk).
   - Skips slugs already present in RESTless and defaults **Import commands as disabled** to `true` so you can verify and enable commands one by one alongside existing `rest_command.*` automations without naming collisions.
4. **Editing, Disabling, or Deleting Commands:**
   - Use the subentry **Configure** (⚙️) or **⋮** menu on the **RESTless** integration page at any time. Enabling, renaming, disabling, or deleting a command reconciles `rest_less.<slug>` immediately with **zero Home Assistant restarts**.

### 2. The `rest_less.<slug>` Action & Response Data (`ServiceResponse`)

Every enabled command registers an action named `rest_less.<slug>` with `SupportsResponse.OPTIONAL`. You can call it as a fire-and-forget action, or capture the HTTP reply in automations and scripts via `response_variable`:

```yaml
action: rest_less.check_printer_job
response_variable: printer_reply
```

The returned `ServiceResponse` dictionary always contains three keys:

| Response Key | Type | Description |
| :--- | :--- | :--- |
| `status` | `int` | HTTP response status code (for example `200`, `201`, `204`, `404`, `500`). |
| `content` | `str` | Raw UTF-8 response body text (`""` when the body is empty). |
| `json` | `dict \| list \| None` | Automatically parsed JSON object/array whenever the response `Content-Type` header contains `json`; gracefully `None` on non-JSON or malformed JSON bodies. |

Downstream condition or template actions can inspect `printer_reply` directly:

```yaml
condition: template
value_template: "{{ printer_reply.status == 200 and printer_reply.json.state == 'printing' }}"
```

> **Error Handling:** Network failures, invalid rendered URLs (which omit the rendered URL to avoid exposing path-embedded secrets), template errors, and timeouts (`1`–`120s`) raise `HomeAssistantError` (with passwords, tokens, URL userinfo, and URL query strings scrubbed) while still recording `last_error` and `last_duration_ms` diagnostics.

### 3. Template Variables in Action Data

Pass arbitrary key-value pairs under `data:` when calling `rest_less.<slug>` (or type a JSON object such as `{"room": "office", "level": 80}` into the `<rest-less>` card's inline variables field). Every key in `data` becomes available as a Jinja2 variable across the command's **URL**, **Custom Headers**, and **Request Payload**, alongside standard Home Assistant template helpers (`states()`, `state_attr()`, `now()`):

- **Configured Command (`slug: set_zone_scene`):**
  - **URL:** `https://bridge.example.org/api/v2/zones/{{ room }}/scene`
  - **Custom Headers:** `{"X-Correlation-ID": "ha-{{ room }}"}`
  - **Payload (`application/json`):**
    ```jinja2
    {"scene": "{{ scene | default('relax') }}", "brightness": {{ level | int(50) }}, "outdoor_lux": {{ states('sensor.outdoor_illuminance') | float(0) }}}
    ```
- **Automation / Script Call:**
  ```yaml
  action: rest_less.set_zone_scene
  data:
    room: office
    scene: focus
    level: 85
  response_variable: scene_result
  ```

### 4. Button Entities (`button.rest_less_<slug>`) & State Attributes

When **Create button entity** is enabled on a command (default `true`), RESTless creates a `ButtonEntity` initially suggested as `button.rest_less_<slug>`:

- **Pressing the Button:** Triggers the command immediately with empty template variables (`{}`), ideal for zero-argument webhooks or commands whose templates read entity states via `states(...)`.
- **Custom Entity ID Renames Preserved:** If you rename the button's entity ID in Home Assistant's Entity Registry (for example, `button.office_gateway_reboot`), RESTless preserves your custom entity ID across Home Assistant restarts, command edits, and slug updates. Only untouched default `button.rest_less_<old_slug>` IDs are auto-renamed if you later change the command's slug.
- **Live Diagnostic State Attributes:** Updated automatically whenever the command runs (whether triggered via `rest_less.<slug>`, a button press, or the Command Console card):

| Attribute | Type | Description |
| :--- | :--- | :--- |
| `last_triggered` | `str \| None` | ISO-8601 UTC timestamp of the most recent execution (`None` before first run). |
| `last_status_code` | `int \| None` | Most recent HTTP status code, or `None` if the last attempt failed before receiving an HTTP response. |
| `last_duration_ms` | `int \| None` | Round-trip request duration in milliseconds. |
| `last_error` | `str \| None` | Scrubbed error message (`<= 255` characters, redacting tokens, passwords, URL userinfo, and URL query strings), or `None` when the last request succeeded. |
| `method` | `str` | Configured uppercase HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`). |

### 5. Sandboxed `@` Local File Bodies (`<config>/rest_less_files/`)

For endpoints that expect exact raw file contents or multi-line scripts (such as `curl --data-binary "@script.ax"`), enable **Allow local file bodies (`rest_less_files`)** during initial integration setup, via **Settings → Devices & Services → RESTless → Configure**, or in the `<rest-less>` card's admin Settings Drawer:

1. Enabling the option creates `<config>/rest_less_files/` in your Home Assistant configuration directory. Place your payload files inside that folder (for example, `<config>/rest_less_files/awtrix/weekend.ax`).
2. Set the command's **Request Payload** to a `@` relative path (static or Jinja2-templated, e.g. `@awtrix/{{ script_name }}.ax`) with the appropriate **Content-Type** (e.g. `text/plain` or `application/octet-stream`). Importing `curl ... --data-binary "@awtrix/weekend.ax"` preserves the `@...` payload token automatically.
3. Trigger the command from an automation or the Command Console card:
   ```yaml
   action: rest_less.push_awtrix_script
   data:
     script_name: weekend
   ```
4. **Sandbox & Byte-Integrity Rules:**
   - Jinja2 templates render first; if the rendered payload begins with `@`, RESTless resolves the relative path strictly inside `<config>/rest_less_files/` and transmits the exact raw bytes (`read_bytes()`, up to **`1 MB` / `1,048,576` bytes**) with `\n` line endings intact and zero JSON wrapping.
   - Absolute paths (`@/etc/...`), home shortcuts (`@~`), parent traversal (`..`), hidden dot segments (`@.env`), directories, and symlinks resolving outside `<config>/rest_less_files/` are rejected with `HomeAssistantError`.
   - When **Allow local file bodies** is `false` (default), any rendered `@...` body raises `HomeAssistantError` rather than silently uploading a literal `"@filename"` string.

---

## Configuration

Add **RESTless Commands** from the Home Assistant **Add Card** picker, tune display settings visually in **Edit Mode** or the in-card **Settings Gear** drawer, or configure it in YAML.

### Minimal YAML

```yaml
type: custom:rest-less
```

### Full YAML Configuration

```yaml
type: custom:rest-less
# card_id: rest_less_abc1234  # Optional; auto-generated per card instance when omitted
admin_lock: true
title: RESTless Commands
show_header: true
haptics: true
height_mode: auto
card_height: 460
compact_density: false
show_disabled: true
show_variables_input: true
show_diagnostics: true
admin_control_only: false
allow_local_file_bodies: false
```

### YAML Options

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `card_id` | `string` | Auto-generated | Unique card instance ID used for per-card Live Settings Gear overrides (`localStorage` + `frontend/set_user_data`). |
| `admin_lock` | `boolean` | `true` | Visible only to HA Admins; locks card display settings in the Live Settings Drawer to Home Assistant Administrators and hides the Settings Gear for non-admin users. |
| `title` | `string` | `"RESTless Commands"` | Header title displayed on the card. |
| `show_header` | `boolean` | `true` | Show or hide the card title header. |
| `haptics` | `boolean` | `true` | Enable Home Assistant Companion App tactile haptic feedback on buttons, sliders, and command confirmations (`0` audio). |
| `height_mode` | `string` | `"auto"` | `"auto"` (full-screen on Panel & Cast), `"fullscreen"`, or `"fixed"`. |
| `card_height` | `number` | `460` | Fixed card height in pixels (`260`–`800`, step `20`). |
| `compact_density` | `boolean` | `false` | Reduce padding between command rows for dense dashboards. |
| `show_disabled` | `boolean` | `true` | Show disabled commands (badged `Disabled`) in the list. |
| `show_variables_input` | `boolean` | `true` | Display inline JSON template variable input on enabled commands. |
| `show_diagnostics` | `boolean` | `true` | Show HTTP status chip, latency (`ms`), timestamp, and scrubbed error banners. |
| `admin_control_only` | `boolean` | `false` | Visible only to HA Admins; restricts dashboard command triggers to Home Assistant Administrators. |
| `allow_local_file_bodies` | `boolean` | `false` | Visible only to HA Admins; toggles hub-level `@` local file-body reading inside `<config>/rest_less_files` (`1 MB` max). |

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
