# Changelog

All notable changes to **RESTless Commands** (`rest-less` / `custom_components/rest_less/`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.3] - 2026-12-14

### Added
- Opt-in sandboxed local file-body uploads (`allow_local_file_bodies`, default `false`) via `file_loader.py`: renders Jinja2 templates first, resolves relative non-hidden `@` paths strictly inside `<config>/rest_less_files` (`1 MB` max, symlink-contained), and sends exact raw bytes (`read_bytes()`) with `\n` line endings preserved.
- Hub-level `RestlessOptionsFlow` (**Settings → Devices & Services → RESTless → Configure**) and HA-admin-only **Allow local file bodies (`rest_less_files`)** toggle in `<rest-less-editor>` / Live Settings Gear drawer synced via `rest_less/mutate` (`set_allow_local_file_bodies`).
- cURL importer (`curl_parser.py`) preservation of `--data-binary "@..."` and `-d "@..."` references.
- Updated tailored GitHub Pages offline demo (`docs/`) to simulate `allow_local_file_bodies` and `@awtrix/{{ script_name }}.ax` local file-body execution.

## [1.0.2] - 2026-12-09

### Fixed
- Removed HTML-like angle brackets (`<slug>`) and literal URLs from `strings.json` and `translations/en.json` so `hassfest` translation validation passes with zero errors.

## [1.0.1] - 2026-12-09

### Fixed
- Removed literal `{...}` JSON/Jinja braces from `strings.json` and `translations/en.json` descriptions to satisfy Home Assistant `hassfest` placeholder identifier validation (`[a-zA-Z_][a-zA-Z0-9_]*`).
- Customized the GitHub Pages interactive demo (`docs/`) for **RESTless**: removed the generic fake entities UI and added an offline in-memory `rest_less` mock backend with working **Run** triggers, Jinja2 variable substitution, **Response Inspector**, **Admin Control Lock** testing, and in-browser **Add Command** / **Import from cURL** controls.

## [1.0.0] - 2026-12-09

### Added
- Public HACS & Home Assistant Marketplace release of the **RESTless Commands** custom integration (`custom_components/rest_less/`) with bundled Lovelace card (`type: custom:rest-less`).
- 1-click UI ConfigFlow (`config_flow: true`), local custom brand icons (`brand/icon.png` & `brand/icon@2x.png`), and automatic registration of `/rest_less_static/rest-less.js` in Lovelace Dashboard Resources (`lovelace/resources`).
- Real-time multi-user WebSocket synchronization (`rest_less/subscribe`, `rest_less/mutate`) for normal (non-admin) household accounts backed by `<config>/.storage/rest_less` and clean uninstall cleanup (`async_remove_entry`).
- Shared visual configuration editor (`<rest-less-editor>`) in both native Home Assistant Edit Mode and the in-card **Live Settings Gear** drawer, zero-lag Card Picker preview, and full-screen Panel & Google Cast support.
