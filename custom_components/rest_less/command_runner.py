"""Execution engine, Jinja2 rendering, smart JSON parsing, and diagnostics for RESTless."""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
import json
import re
import time
from typing import Any
from urllib.parse import quote, urlsplit

import aiohttp

from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.core import HomeAssistant, ServiceResponse
from homeassistant.exceptions import HomeAssistantError, TemplateError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.template import Template
from homeassistant.util import dt as dt_util

from .const import (
    AUTH_API_KEY,
    AUTH_BASIC,
    AUTH_BEARER,
    CONF_AUTH_HEADER_NAME,
    CONF_AUTH_PASSWORD,
    CONF_AUTH_TOKEN,
    CONF_AUTH_TYPE,
    CONF_AUTH_USERNAME,
    CONF_CONTENT_TYPE,
    CONF_HEADERS,
    CONF_METHOD,
    CONF_NAME,
    CONF_PAYLOAD,
    CONF_SLUG,
    CONF_TIMEOUT,
    CONF_URL,
    CONF_VERIFY_SSL,
    DEFAULT_AUTH_HEADER_NAME,
    DEFAULT_AUTH_TYPE,
    DEFAULT_CONTENT_TYPE,
    DEFAULT_METHOD,
    DEFAULT_TIMEOUT,
    DEFAULT_VERIFY_SSL,
    DOMAIN,
    MAX_ERROR_LENGTH,
    MAX_TIMEOUT,
    MIN_TIMEOUT,
    SIGNAL_DIAG_PREFIX,
    TEST_PREVIEW_MAX_CHARS,
)
from .file_loader import async_load_local_file_body

_URL_USERINFO_RE = re.compile(r"(https?://)([^/\s:@]+):([^/\s@]+)@")
_URL_QUERY_RE = re.compile(r"(https?://[^\s\"'<>?#]+)\?[^\s\"'<>#]*")
_BEARER_TOKEN_RE = re.compile(r"(Bearer\s+)[^\s\"',;]+", flags=re.IGNORECASE)


@dataclass(slots=True)
class CommandDiagnostics:
    """In-memory diagnostic snapshot for the most recent execution of a command."""

    last_triggered: str | None = None
    last_status_code: int | None = None
    last_duration_ms: int | None = None
    last_error: str | None = None
    last_response_preview: str | None = None

    def as_dict(self) -> dict[str, Any]:
        """Serialize diagnostic fields for entity attributes and WebSocket state."""
        return {
            "last_triggered": self.last_triggered,
            "last_status_code": self.last_status_code,
            "last_duration_ms": self.last_duration_ms,
            "last_error": self.last_error,
            "last_response_preview": self.last_response_preview,
        }


@dataclass(slots=True)
class RestlessRuntimeData:
    """Runtime container stored on `entry.runtime_data`."""

    entry: ConfigEntry
    registered_services: dict[str, str] = field(default_factory=dict)
    subentry_slugs: dict[str, str] = field(default_factory=dict)
    diagnostics: dict[str, CommandDiagnostics] = field(default_factory=dict)
    button_entities: dict[str, Any] = field(default_factory=dict)
    add_button_entities: AddConfigEntryEntitiesCallback | None = None
    ws_subscribers: set[Callable[[], None]] = field(default_factory=set)

    def get_diagnostics(self, subentry_id: str) -> CommandDiagnostics:
        """Return (or initialize) diagnostic state for `subentry_id`."""
        diag = self.diagnostics.get(subentry_id)
        if diag is None:
            diag = CommandDiagnostics()
            self.diagnostics[subentry_id] = diag
        return diag

    def notify_ws_subscribers(self) -> None:
        """Push updated command & diagnostic snapshots to active WebSocket listeners."""
        for callback_fn in list(self.ws_subscribers):
            callback_fn()


def get_active_runtime(hass: HomeAssistant) -> RestlessRuntimeData | None:
    """Return the active `RestlessRuntimeData` instance if the hub entry is loaded."""
    domain_data = hass.data.get(DOMAIN)
    if isinstance(domain_data, dict):
        runtime = domain_data.get("runtime")
        if isinstance(runtime, RestlessRuntimeData):
            return runtime
    return None


def scrub_secrets(
    raw_text: str,
    config: Mapping[str, Any],
    *,
    max_length: int | None = MAX_ERROR_LENGTH,
) -> str:
    """Strip passwords, tokens, URL userinfo, and URL query parameters from diagnostic strings."""
    if not raw_text:
        return ""

    cleaned = _URL_USERINFO_RE.sub(r"\1***:***@", raw_text)
    cleaned = _URL_QUERY_RE.sub(r"\1?***REDACTED***", cleaned)
    cleaned = _BEARER_TOKEN_RE.sub(r"\1***REDACTED***", cleaned)

    candidates: list[str] = []
    for key in (CONF_AUTH_PASSWORD, CONF_AUTH_TOKEN):
        secret_val = str(config.get(key) or "").strip()
        if secret_val:
            candidates.append(secret_val)
            url_quoted = quote(secret_val, safe="")
            if url_quoted and url_quoted != secret_val:
                candidates.append(url_quoted)

    username = str(config.get(CONF_AUTH_USERNAME) or "").strip()
    password = str(config.get(CONF_AUTH_PASSWORD) or "").strip()
    if username and password:
        b64_pair = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        candidates.append(b64_pair)

    for secret in sorted(set(candidates), key=len, reverse=True):
        cleaned = cleaned.replace(secret, "***REDACTED***")

    if max_length is not None and len(cleaned) > max_length:
        return cleaned[: max_length - 3] + "..."
    return cleaned


def _render_template_string(
    hass: HomeAssistant,
    raw_value: str,
    variables: Mapping[str, Any],
    field_name: str,
) -> str:
    """Render a Jinja2 template string (or pass static strings straight through)."""
    if not raw_value:
        return ""
    if "{{" not in raw_value and "{%" not in raw_value and "{#" not in raw_value:
        return raw_value
    tpl = Template(raw_value, hass)
    rendered = tpl.async_render(variables=dict(variables), parse_result=False)
    return "" if rendered is None else str(rendered)


def _record_and_broadcast_diagnostics(
    hass: HomeAssistant,
    subentry_id: str | None,
    *,
    triggered_at: str,
    status_code: int | None,
    duration_ms: int,
    error_text: str | None,
    response_preview: str | None,
) -> None:
    """Update diagnostics for `subentry_id` and notify button entities & WS clients."""
    if not subentry_id:
        return
    runtime = get_active_runtime(hass)
    if runtime is not None:
        diag = runtime.get_diagnostics(subentry_id)
        diag.last_triggered = triggered_at
        diag.last_status_code = status_code
        diag.last_duration_ms = duration_ms
        diag.last_error = error_text
        diag.last_response_preview = response_preview
        runtime.notify_ws_subscribers()

    async_dispatcher_send(hass, f"{SIGNAL_DIAG_PREFIX}{subentry_id}")


async def _async_run_http_request(
    hass: HomeAssistant,
    config: Mapping[str, Any],
    variables: Mapping[str, Any],
    subentry_id: str | None = None,
) -> tuple[dict[str, Any], int]:
    """Execute the configured HTTP request and return `(ServiceResponse_dict, duration_ms)`."""
    slug = str(config.get(CONF_SLUG) or config.get(CONF_NAME) or "command")
    method = str(config.get(CONF_METHOD) or DEFAULT_METHOD).upper()
    verify_ssl = bool(config.get(CONF_VERIFY_SSL, DEFAULT_VERIFY_SSL))

    raw_timeout = config.get(CONF_TIMEOUT, DEFAULT_TIMEOUT)
    try:
        timeout_sec = int(float(raw_timeout))
    except (TypeError, ValueError):
        timeout_sec = DEFAULT_TIMEOUT
    timeout_sec = max(MIN_TIMEOUT, min(MAX_TIMEOUT, timeout_sec))

    triggered_at = dt_util.utcnow().isoformat()
    started = time.perf_counter()

    try:
        rendered_url = _render_template_string(
            hass,
            str(config.get(CONF_URL) or ""),
            variables,
            CONF_URL,
        ).strip()

        parsed_url = urlsplit(rendered_url)
        if not rendered_url:
            raise ValueError(
                "Rendered URL is empty; must begin with http:// or https:// and include a host."
            )
        if parsed_url.scheme not in {"http", "https"}:
            raise ValueError(
                "Rendered URL must begin with http:// or https:// and include a host (invalid or missing scheme)."
            )
        if not parsed_url.netloc:
            raise ValueError(
                "Rendered URL must begin with http:// or https:// and include a host (missing host)."
            )

        rendered_headers: dict[str, str] = {}
        raw_headers = config.get(CONF_HEADERS)
        if isinstance(raw_headers, Mapping):
            for h_key, h_val in raw_headers.items():
                key_clean = str(h_key).strip()
                if not key_clean:
                    continue
                rendered_headers[key_clean] = _render_template_string(
                    hass,
                    "" if h_val is None else str(h_val),
                    variables,
                    f"headers.{key_clean}",
                )

        raw_payload = str(config.get(CONF_PAYLOAD) or "")
        rendered_payload = (
            _render_template_string(hass, raw_payload, variables, CONF_PAYLOAD)
            if raw_payload
            else ""
        )

        content_type = str(config.get(CONF_CONTENT_TYPE) or DEFAULT_CONTENT_TYPE).strip()
        has_ct_header = any(k.lower() == "content-type" for k in rendered_headers)
        if content_type and not has_ct_header and (
            rendered_payload or method in {"POST", "PUT", "PATCH"}
        ):
            rendered_headers["Content-Type"] = content_type

        auth_type = str(config.get(CONF_AUTH_TYPE) or DEFAULT_AUTH_TYPE).lower()
        basic_auth: aiohttp.BasicAuth | None = None

        if auth_type == AUTH_BEARER:
            token = str(config.get(CONF_AUTH_TOKEN) or "").strip()
            if token:
                rendered_headers["Authorization"] = f"Bearer {token}"
        elif auth_type == AUTH_API_KEY:
            token = str(config.get(CONF_AUTH_TOKEN) or "").strip()
            header_name = (
                str(config.get(CONF_AUTH_HEADER_NAME) or DEFAULT_AUTH_HEADER_NAME).strip()
                or DEFAULT_AUTH_HEADER_NAME
            )
            if token:
                rendered_headers[header_name] = token
        elif auth_type == AUTH_BASIC:
            username = str(config.get(CONF_AUTH_USERNAME) or "")
            password = str(config.get(CONF_AUTH_PASSWORD) or "")
            if username or password:
                if hasattr(aiohttp, "encode_basic_auth"):
                    rendered_headers["Authorization"] = aiohttp.encode_basic_auth(
                        username,
                        password,
                    )
                else:
                    basic_auth = aiohttp.BasicAuth(username, password)

        if rendered_payload.startswith("@"):
            body_bytes: bytes | None = await async_load_local_file_body(
                hass,
                rendered_payload,
            )
        else:
            body_bytes = rendered_payload.encode("utf-8") if rendered_payload else None

        session = async_get_clientsession(hass, verify_ssl=verify_ssl)

        async with asyncio.timeout(timeout_sec):
            async with session.request(
                method,
                rendered_url,
                headers=rendered_headers,
                data=body_bytes,
                auth=basic_auth,
            ) as response:
                status_code = int(response.status)
                content_text = await response.text()
                resp_content_type = (
                    response.content_type
                    or response.headers.get("Content-Type", "")
                    or ""
                )

        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))

        parsed_json: dict[str, Any] | list[Any] | None = None
        if "json" in resp_content_type.lower() and content_text.strip():
            try:
                decoded = json.loads(content_text)
                if isinstance(decoded, (dict, list)):
                    parsed_json = decoded
            except (json.JSONDecodeError, TypeError, ValueError):
                parsed_json = None

        preview = scrub_secrets(
            content_text,
            config,
            max_length=TEST_PREVIEW_MAX_CHARS,
        )
        _record_and_broadcast_diagnostics(
            hass,
            subentry_id,
            triggered_at=triggered_at,
            status_code=status_code,
            duration_ms=duration_ms,
            error_text=None,
            response_preview=preview,
        )
        return (
            {
                "status": status_code,
                "content": content_text,
                "json": parsed_json,
            },
            duration_ms,
        )

    except TimeoutError as err:
        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        msg = scrub_secrets(
            f"Request timed out after {timeout_sec}s",
            config,
            max_length=MAX_ERROR_LENGTH,
        )
        _record_and_broadcast_diagnostics(
            hass,
            subentry_id,
            triggered_at=triggered_at,
            status_code=None,
            duration_ms=duration_ms,
            error_text=msg,
            response_preview=None,
        )
        raise HomeAssistantError(f"RESTless command '{slug}' timed out: {msg}") from err

    except (HomeAssistantError, aiohttp.ClientError, TemplateError, ValueError) as err:
        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        raw_err = str(err).strip() or err.__class__.__name__
        msg = scrub_secrets(raw_err, config, max_length=MAX_ERROR_LENGTH)
        _record_and_broadcast_diagnostics(
            hass,
            subentry_id,
            triggered_at=triggered_at,
            status_code=None,
            duration_ms=duration_ms,
            error_text=msg,
            response_preview=None,
        )
        raise HomeAssistantError(f"RESTless command '{slug}' failed: {msg}") from err


async def async_execute_command(
    hass: HomeAssistant,
    subentry: ConfigSubentry | Mapping[str, Any],
    variables: Mapping[str, Any] | None = None,
    *,
    subentry_id: str | None = None,
) -> ServiceResponse:
    """Execute a RESTless command and return a `ServiceResponse` dictionary."""
    if isinstance(subentry, ConfigSubentry):
        config: Mapping[str, Any] = subentry.data
        resolved_subentry_id = subentry_id or subentry.subentry_id
    else:
        config = subentry
        resolved_subentry_id = subentry_id

    response_dict, _ = await _async_run_http_request(
        hass,
        config=config,
        variables=variables or {},
        subentry_id=resolved_subentry_id,
    )
    return response_dict


async def async_preview_command(
    hass: HomeAssistant,
    config: Mapping[str, Any],
) -> dict[str, Any]:
    """Run an inline Config Flow test request and format status, duration, and preview."""
    started = time.perf_counter()
    try:
        response_dict, duration_ms = await _async_run_http_request(
            hass,
            config=config,
            variables={},
            subentry_id=None,
        )
    except HomeAssistantError as err:
        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return {
            "ok": False,
            "status": "ERROR",
            "duration_ms": duration_ms,
            "response_preview": scrub_secrets(
                str(err),
                config,
                max_length=TEST_PREVIEW_MAX_CHARS,
            ),
        }

    raw_preview = str(response_dict.get("content") or "").strip()
    if not raw_preview:
        raw_preview = "(empty response body)"
    preview = scrub_secrets(raw_preview, config, max_length=TEST_PREVIEW_MAX_CHARS)

    return {
        "ok": True,
        "status": str(response_dict["status"]),
        "duration_ms": duration_ms,
        "response_preview": preview,
    }
