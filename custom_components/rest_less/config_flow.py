"""Config flow and CommandSubentryFlow for the RESTless integration."""

from __future__ import annotations

from collections.abc import Mapping
import json
import re
from types import MappingProxyType
from typing import Any
from urllib.parse import urlsplit

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    ConfigSubentry,
    ConfigSubentryFlow,
    OptionsFlow,
    SubentryFlowResult,
)
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError, TemplateError
from homeassistant.helpers.selector import (
    BooleanSelector,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    ObjectSelector,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TemplateSelector,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)
from homeassistant.helpers.template import Template
from homeassistant.util import slugify
import voluptuous as vol

from .command_runner import async_preview_command
from .const import (
    AUTH_API_KEY,
    AUTH_BASIC,
    AUTH_BEARER,
    AUTH_NONE,
    CONF_ALLOW_LOCAL_FILE_BODIES,
    CONF_AUTH_HEADER_NAME,
    CONF_AUTH_PASSWORD,
    CONF_AUTH_TOKEN,
    CONF_AUTH_TYPE,
    CONF_AUTH_USERNAME,
    CONF_CONTENT_TYPE,
    CONF_CREATE_BUTTON,
    CONF_CURL_COMMAND,
    CONF_ENABLED,
    CONF_HEADERS,
    CONF_IMPORT_AS_DISABLED,
    CONF_METHOD,
    CONF_NAME,
    CONF_PAYLOAD,
    CONF_SLUG,
    CONF_TEST_BEFORE_SAVE,
    CONF_TEST_NEXT_ACTION,
    CONF_TIMEOUT,
    CONF_URL,
    CONF_VERIFY_SSL,
    CONTENT_TYPE_PRESETS,
    DEFAULT_ALLOW_LOCAL_FILE_BODIES,
    DEFAULT_AUTH_HEADER_NAME,
    DEFAULT_AUTH_TYPE,
    DEFAULT_CONTENT_TYPE,
    DEFAULT_CREATE_BUTTON,
    DEFAULT_ENABLED,
    DEFAULT_IMPORT_AS_DISABLED,
    DEFAULT_METHOD,
    DEFAULT_TIMEOUT,
    DEFAULT_VERIFY_SSL,
    DOMAIN,
    HTTP_METHODS,
    HUB_TITLE,
    HUB_UNIQUE_ID,
    MAX_TIMEOUT,
    MIN_TIMEOUT,
    SUBENTRY_TYPE_COMMAND,
)
from .curl_parser import CurlParseError, parse_curl
from .file_loader import async_ensure_local_files_dir, is_local_file_bodies_enabled
from .yaml_importer import YamlScanResult, async_scan_yaml_rest_commands

_VALID_SLUG_RE = re.compile(r"^[a-z0-9_]+$")


def _default_command_draft() -> dict[str, Any]:
    return {
        CONF_NAME: "",
        CONF_SLUG: "",
        CONF_ENABLED: DEFAULT_ENABLED,
        CONF_METHOD: DEFAULT_METHOD,
        CONF_URL: "",
        CONF_AUTH_TYPE: DEFAULT_AUTH_TYPE,
        CONF_AUTH_USERNAME: "",
        CONF_AUTH_PASSWORD: "",
        CONF_AUTH_TOKEN: "",
        CONF_AUTH_HEADER_NAME: DEFAULT_AUTH_HEADER_NAME,
        CONF_HEADERS: {},
        CONF_CONTENT_TYPE: DEFAULT_CONTENT_TYPE,
        CONF_PAYLOAD: "",
        CONF_VERIFY_SSL: DEFAULT_VERIFY_SSL,
        CONF_TIMEOUT: DEFAULT_TIMEOUT,
        CONF_CREATE_BUTTON: DEFAULT_CREATE_BUTTON,
    }


class RestlessConfigFlow(ConfigFlow, domain=DOMAIN):
    """Handle the single-instance parent RESTless hub config flow."""

    VERSION = 1

    async def async_step_user(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> ConfigFlowResult:
        """Create the single RESTless hub entry with optional local file-body support."""
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")

        await self.async_set_unique_id(HUB_UNIQUE_ID)
        self._abort_if_unique_id_configured()

        if user_input is not None:
            allow_local_files = bool(
                user_input.get(
                    CONF_ALLOW_LOCAL_FILE_BODIES,
                    DEFAULT_ALLOW_LOCAL_FILE_BODIES,
                )
            )
            if allow_local_files:
                await async_ensure_local_files_dir(self.hass)
            return self.async_create_entry(
                title=HUB_TITLE,
                data={CONF_ALLOW_LOCAL_FILE_BODIES: allow_local_files},
                options={CONF_ALLOW_LOCAL_FILE_BODIES: allow_local_files},
            )

        schema = vol.Schema(
            {
                vol.Optional(
                    CONF_ALLOW_LOCAL_FILE_BODIES,
                    default=DEFAULT_ALLOW_LOCAL_FILE_BODIES,
                ): BooleanSelector(),
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema)

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: ConfigEntry,
    ) -> RestlessOptionsFlow:
        """Return the options flow handler for the RESTless hub entry."""
        return RestlessOptionsFlow()

    @classmethod
    @callback
    def async_get_supported_subentry_types(
        cls,
        config_entry: ConfigEntry,
    ) -> dict[str, type[ConfigSubentryFlow]]:
        """Register the `command` subentry flow on the parent hub entry."""
        return {SUBENTRY_TYPE_COMMAND: CommandSubentryFlow}


class RestlessOptionsFlow(OptionsFlow):
    """Handle hub-level options (`allow_local_file_bodies`) for RESTless."""

    async def async_step_init(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> ConfigFlowResult:
        """Manage RESTless hub settings without re-adding the integration."""
        current_allow = is_local_file_bodies_enabled(
            self.hass,
            self.config_entry,
        )

        if user_input is not None:
            allow_local_files = bool(
                user_input.get(CONF_ALLOW_LOCAL_FILE_BODIES, current_allow)
            )
            if allow_local_files:
                await async_ensure_local_files_dir(self.hass)
            merged_options = {
                **dict(self.config_entry.options),
                CONF_ALLOW_LOCAL_FILE_BODIES: allow_local_files,
            }
            return self.async_create_entry(title="", data=merged_options)

        schema = vol.Schema(
            {
                vol.Optional(
                    CONF_ALLOW_LOCAL_FILE_BODIES,
                    default=current_allow,
                ): BooleanSelector(),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)


class CommandSubentryFlow(ConfigSubentryFlow):
    """Handle adding, importing, testing, and reconfiguring RESTless commands."""

    def __init__(self) -> None:
        """Initialize draft state for the subentry wizard."""
        super().__init__()
        self._draft: dict[str, Any] = _default_command_draft()
        self._is_reconfigure: bool = False
        self._yaml_scan: YamlScanResult | None = None

    def _existing_other_slugs(self) -> set[str]:
        """Return existing subentry slugs on the parent hub, excluding any active reconfigure target."""
        entry = self._get_entry()
        active_id: str | None = None
        if self._is_reconfigure:
            active_id = self._get_reconfigure_subentry().subentry_id
        slugs: set[str] = set()
        for sub_id, sub in entry.subentries.items():
            if active_id and sub_id == active_id:
                continue
            cand = str(sub.data.get(CONF_SLUG) or "").strip()
            if cand:
                slugs.add(cand)
        return slugs

    def _ensure_unique_suggested_slug(self, base_slug: str) -> str:
        """Disambiguate an auto-inferred slug (e.g. from cURL) if already taken."""
        cleaned = slugify(base_slug) or "rest_command"
        existing = self._existing_other_slugs()
        if cleaned not in existing:
            return cleaned
        suffix = 2
        while f"{cleaned}_{suffix}" in existing:
            suffix += 1
        return f"{cleaned}_{suffix}"

    async def async_step_user(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Step 1: Choose manual configuration, cURL import, or read-only YAML import."""
        self._is_reconfigure = False
        return self.async_show_menu(
            step_id="user",
            menu_options=["manual", "curl", "import_yaml"],
        )

    async def async_step_manual(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Start manual command creation."""
        self._draft = _default_command_draft()
        return await self.async_step_configure(user_input)

    async def async_step_reconfigure(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Edit an existing RESTless command subentry."""
        if not self._is_reconfigure:
            self._is_reconfigure = True
            subentry = self._get_reconfigure_subentry()
            merged = _default_command_draft()
            merged.update(dict(subentry.data))
            self._draft = merged
        return await self.async_step_configure(user_input)

    async def async_step_curl(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Step 2A: Parse a pasted cURL command and pre-populate the configure step."""
        errors: dict[str, str] = {}
        raw_curl = ""

        if user_input is not None:
            raw_curl = str(user_input.get(CONF_CURL_COMMAND) or "")
            try:
                parsed = parse_curl(raw_curl)
                parsed[CONF_SLUG] = self._ensure_unique_suggested_slug(parsed[CONF_SLUG])
                self._draft = parsed
                return await self.async_step_configure()
            except CurlParseError:
                errors[CONF_CURL_COMMAND] = "invalid_curl"

        schema = vol.Schema(
            {
                vol.Required(CONF_CURL_COMMAND, default=raw_curl): TextSelector(
                    TextSelectorConfig(multiline=True)
                ),
            }
        )
        return self.async_show_form(
            step_id="curl",
            data_schema=schema,
            errors=errors,
        )

    async def async_step_import_yaml(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Step 2B: Read-only scan of `configuration.yaml` and `packages` for `rest_command`."""
        entry = self._get_entry()
        if self._yaml_scan is None:
            try:
                self._yaml_scan = await async_scan_yaml_rest_commands(
                    self.hass,
                    self._existing_other_slugs(),
                )
            except HomeAssistantError:
                return self.async_abort(reason="yaml_read_error")

        scan = self._yaml_scan
        if not scan.discovered:
            return self.async_abort(
                reason="no_new_yaml_commands",
                description_placeholders={
                    "skipped_count": str(len(scan.skipped_slugs)),
                },
            )

        if user_input is not None:
            import_as_disabled = bool(
                user_input.get(CONF_IMPORT_AS_DISABLED, DEFAULT_IMPORT_AS_DISABLED)
            )
            for item in scan.discovered:
                sub_data = {
                    **item.data,
                    CONF_ENABLED: not import_as_disabled,
                }
                subentry = ConfigSubentry(
                    data=MappingProxyType(sub_data),
                    subentry_type=SUBENTRY_TYPE_COMMAND,
                    title=str(sub_data[CONF_NAME]),
                    unique_id=str(sub_data[CONF_SLUG]),
                )
                self.hass.config_entries.async_add_subentry(entry, subentry)

            return self.async_abort(
                reason="yaml_import_complete",
                description_placeholders={
                    "imported_count": str(len(scan.discovered)),
                    "skipped_count": str(len(scan.skipped_slugs)),
                    "state_label": "disabled" if import_as_disabled else "enabled",
                },
            )

        discovered_summary = ", ".join(
            f"`{item.slug}` ({item.source})" for item in scan.discovered
        )
        schema = vol.Schema(
            {
                vol.Required(
                    CONF_IMPORT_AS_DISABLED,
                    default=DEFAULT_IMPORT_AS_DISABLED,
                ): BooleanSelector(),
            }
        )
        return self.async_show_form(
            step_id="import_yaml",
            data_schema=schema,
            description_placeholders={
                "discovered_count": str(len(scan.discovered)),
                "discovered_commands": discovered_summary,
                "skipped_count": str(len(scan.skipped_slugs)),
            },
        )

    def _build_configure_schema(self, current: Mapping[str, Any]) -> vol.Schema:
        """Construct the full selector schema for `async_step_configure`."""
        auth_options = [
            SelectOptionDict(value=AUTH_NONE, label="None"),
            SelectOptionDict(value=AUTH_BEARER, label="Bearer Token"),
            SelectOptionDict(value=AUTH_BASIC, label="HTTP Basic Auth"),
            SelectOptionDict(value=AUTH_API_KEY, label="Custom API Key Header"),
        ]
        method_options = [
            SelectOptionDict(value=m, label=m) for m in HTTP_METHODS
        ]
        content_type_options = [
            SelectOptionDict(value=ct, label=ct) for ct in CONTENT_TYPE_PRESETS
        ]

        raw_schema = vol.Schema(
            {
                vol.Required(CONF_NAME): TextSelector(),
                vol.Optional(CONF_SLUG): TextSelector(),
                vol.Required(CONF_ENABLED, default=DEFAULT_ENABLED): BooleanSelector(),
                vol.Required(CONF_METHOD, default=DEFAULT_METHOD): SelectSelector(
                    SelectSelectorConfig(
                        options=method_options,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Required(CONF_URL): TemplateSelector(),
                vol.Required(CONF_AUTH_TYPE, default=DEFAULT_AUTH_TYPE): SelectSelector(
                    SelectSelectorConfig(
                        options=auth_options,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Optional(CONF_AUTH_USERNAME, default=""): TextSelector(),
                vol.Optional(CONF_AUTH_PASSWORD, default=""): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
                vol.Optional(CONF_AUTH_TOKEN, default=""): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
                vol.Optional(
                    CONF_AUTH_HEADER_NAME,
                    default=DEFAULT_AUTH_HEADER_NAME,
                ): TextSelector(),
                vol.Optional(CONF_HEADERS, default={}): ObjectSelector(),
                vol.Optional(
                    CONF_CONTENT_TYPE,
                    default=DEFAULT_CONTENT_TYPE,
                ): SelectSelector(
                    SelectSelectorConfig(
                        options=content_type_options,
                        custom_value=True,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Optional(CONF_PAYLOAD, default=""): TemplateSelector(),
                vol.Required(
                    CONF_VERIFY_SSL,
                    default=DEFAULT_VERIFY_SSL,
                ): BooleanSelector(),
                vol.Required(CONF_TIMEOUT, default=DEFAULT_TIMEOUT): NumberSelector(
                    NumberSelectorConfig(
                        min=MIN_TIMEOUT,
                        max=MAX_TIMEOUT,
                        step=1,
                        unit_of_measurement="s",
                        mode=NumberSelectorMode.BOX,
                    )
                ),
                vol.Required(
                    CONF_CREATE_BUTTON,
                    default=DEFAULT_CREATE_BUTTON,
                ): BooleanSelector(),
                vol.Optional(CONF_TEST_BEFORE_SAVE, default=False): BooleanSelector(),
            }
        )

        suggested: dict[str, Any] = {
            k: v
            for k, v in current.items()
            if k != CONF_SLUG or (isinstance(v, str) and v.strip())
        }
        return self.add_suggested_values_to_schema(raw_schema, suggested)

    def _validate_configure_input(
        self,
        user_input: Mapping[str, Any],
    ) -> tuple[dict[str, Any], dict[str, str]]:
        """Validate template-safe URL, JSON body, headers, and slug uniqueness."""
        errors: dict[str, str] = {}

        name = str(user_input.get(CONF_NAME) or "").strip()
        if not name:
            errors[CONF_NAME] = "empty_name"

        if CONF_SLUG in user_input:
            explicit_slug = str(user_input.get(CONF_SLUG) or "").strip()
            if not explicit_slug:
                errors[CONF_SLUG] = "empty_slug"
                resolved_slug = ""
            else:
                resolved_slug = slugify(explicit_slug)
                if not resolved_slug or not _VALID_SLUG_RE.match(resolved_slug):
                    errors[CONF_SLUG] = "invalid_slug"
        else:
            resolved_slug = slugify(name)
            if not resolved_slug or not _VALID_SLUG_RE.match(resolved_slug):
                errors[CONF_SLUG] = "empty_slug"

        if resolved_slug and CONF_SLUG not in errors:
            if resolved_slug in self._existing_other_slugs():
                errors[CONF_SLUG] = "duplicate_slug"

        method = str(user_input.get(CONF_METHOD) or DEFAULT_METHOD).strip().upper()
        if method not in HTTP_METHODS:
            errors[CONF_METHOD] = "invalid_method"

        url = str(user_input.get(CONF_URL) or "").strip()
        if not url:
            errors[CONF_URL] = "invalid_url"
        elif "{{" in url or "{%" in url:
            try:
                Template(url, self.hass).ensure_valid()
            except TemplateError:
                errors[CONF_URL] = "invalid_template"
        else:
            parsed = urlsplit(url)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                errors[CONF_URL] = "invalid_url"

        raw_headers = user_input.get(CONF_HEADERS)
        cleaned_headers: dict[str, str] = {}
        if raw_headers is None or raw_headers == "":
            cleaned_headers = {}
        elif not isinstance(raw_headers, Mapping):
            errors[CONF_HEADERS] = "invalid_headers"
        else:
            for h_key, h_val in raw_headers.items():
                key_str = str(h_key).strip()
                if not key_str:
                    continue
                val_str = "" if h_val is None else str(h_val)
                if "{{" in val_str or "{%" in val_str:
                    try:
                        Template(val_str, self.hass).ensure_valid()
                    except TemplateError:
                        errors[CONF_HEADERS] = "invalid_template"
                        break
                cleaned_headers[key_str] = val_str

        content_type = str(
            user_input.get(CONF_CONTENT_TYPE) or DEFAULT_CONTENT_TYPE
        ).strip()
        payload = str(user_input.get(CONF_PAYLOAD) or "")
        if payload.strip():
            if "{{" in payload or "{%" in payload:
                try:
                    Template(payload, self.hass).ensure_valid()
                except TemplateError:
                    errors[CONF_PAYLOAD] = "invalid_template"
            elif (
                not payload.startswith("@")
                and content_type.lower().split(";", 1)[0].strip() == "application/json"
            ):
                try:
                    json.loads(payload)
                except (json.JSONDecodeError, TypeError, ValueError):
                    errors[CONF_PAYLOAD] = "invalid_json"

        raw_timeout = user_input.get(CONF_TIMEOUT, DEFAULT_TIMEOUT)
        try:
            timeout = int(float(raw_timeout))
        except (TypeError, ValueError):
            timeout = DEFAULT_TIMEOUT
        if timeout < MIN_TIMEOUT or timeout > MAX_TIMEOUT:
            errors[CONF_TIMEOUT] = "invalid_timeout"
            timeout = max(MIN_TIMEOUT, min(MAX_TIMEOUT, timeout))

        auth_type = str(user_input.get(CONF_AUTH_TYPE) or DEFAULT_AUTH_TYPE).strip().lower()
        if auth_type not in {AUTH_NONE, AUTH_BEARER, AUTH_BASIC, AUTH_API_KEY}:
            auth_type = AUTH_NONE

        auth_header_name = (
            str(user_input.get(CONF_AUTH_HEADER_NAME) or DEFAULT_AUTH_HEADER_NAME).strip()
            or DEFAULT_AUTH_HEADER_NAME
        )

        cleaned = {
            CONF_NAME: name,
            CONF_SLUG: resolved_slug,
            CONF_ENABLED: bool(user_input.get(CONF_ENABLED, DEFAULT_ENABLED)),
            CONF_METHOD: method,
            CONF_URL: url,
            CONF_AUTH_TYPE: auth_type,
            CONF_AUTH_USERNAME: str(user_input.get(CONF_AUTH_USERNAME) or ""),
            CONF_AUTH_PASSWORD: str(user_input.get(CONF_AUTH_PASSWORD) or ""),
            CONF_AUTH_TOKEN: str(user_input.get(CONF_AUTH_TOKEN) or ""),
            CONF_AUTH_HEADER_NAME: auth_header_name,
            CONF_HEADERS: cleaned_headers,
            CONF_CONTENT_TYPE: content_type,
            CONF_PAYLOAD: payload,
            CONF_VERIFY_SSL: bool(user_input.get(CONF_VERIFY_SSL, DEFAULT_VERIFY_SSL)),
            CONF_TIMEOUT: timeout,
            CONF_CREATE_BUTTON: bool(
                user_input.get(CONF_CREATE_BUTTON, DEFAULT_CREATE_BUTTON)
            ),
        }
        return cleaned, errors

    def _async_save_draft(self) -> SubentryFlowResult:
        """Persist `self._draft` as either a new or updated `ConfigSubentry`."""
        title = str(self._draft[CONF_NAME])
        slug = str(self._draft[CONF_SLUG])

        if self._is_reconfigure:
            entry = self._get_entry()
            subentry = self._get_reconfigure_subentry()
            return self.async_update_and_abort(
                entry,
                subentry,
                title=title,
                unique_id=slug,
                data=dict(self._draft),
            )

        return self.async_create_entry(
            title=title,
            data=dict(self._draft),
            unique_id=slug,
        )

    async def async_step_configure(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Step 3: Configure or edit a RESTless command with optional test-before-save."""
        errors: dict[str, str] = {}
        display_values: dict[str, Any] = dict(self._draft)

        if user_input is not None:
            cleaned, errors = self._validate_configure_input(user_input)
            display_values = {
                **cleaned,
                CONF_SLUG: user_input.get(CONF_SLUG, cleaned[CONF_SLUG]),
                CONF_HEADERS: user_input.get(CONF_HEADERS, cleaned[CONF_HEADERS]),
                CONF_TEST_BEFORE_SAVE: bool(
                    user_input.get(CONF_TEST_BEFORE_SAVE, False)
                ),
            }
            if not errors:
                self._draft = cleaned
                if bool(user_input.get(CONF_TEST_BEFORE_SAVE, False)):
                    return await self.async_step_test()
                return self._async_save_draft()

        return self.async_show_form(
            step_id="configure",
            data_schema=self._build_configure_schema(display_values),
            errors=errors,
        )

    async def async_step_test(
        self,
        user_input: dict[str, Any] | None = None,
    ) -> SubentryFlowResult:
        """Step 4: Execute an inline test request and preview status, duration, and body."""
        if user_input is not None:
            action = str(user_input.get(CONF_TEST_NEXT_ACTION) or "save")
            if action == "back":
                return await self.async_step_configure()
            return self._async_save_draft()

        preview = await async_preview_command(self.hass, self._draft)
        next_options = [
            SelectOptionDict(value="save", label="Save command"),
            SelectOptionDict(value="back", label="Back to configuration"),
        ]
        schema = vol.Schema(
            {
                vol.Required(CONF_TEST_NEXT_ACTION, default="save"): SelectSelector(
                    SelectSelectorConfig(
                        options=next_options,
                        mode=SelectSelectorMode.LIST,
                    )
                ),
            }
        )
        return self.async_show_form(
            step_id="test",
            data_schema=schema,
            description_placeholders={
                "command_name": str(self._draft.get(CONF_NAME) or ""),
                "method": str(self._draft.get(CONF_METHOD) or DEFAULT_METHOD),
                "status": str(preview["status"]),
                "duration_ms": str(preview["duration_ms"]),
                "response_preview": str(preview["response_preview"]),
            },
        )
