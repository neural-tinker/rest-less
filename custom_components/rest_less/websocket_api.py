"""Real-time non-admin WebSocket API for the bundled RESTless Command Console card."""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.components.websocket_api import ActiveConnection
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
import voluptuous as vol

from .command_runner import (
    RestlessRuntimeData,
    async_execute_command,
    get_active_runtime,
    scrub_secrets,
)
from .const import (
    AUTH_NONE,
    CONF_ADMIN_CONTROL_ONLY,
    CONF_ALLOW_LOCAL_FILE_BODIES,
    CONF_AUTH_HEADER_NAME,
    CONF_AUTH_TYPE,
    CONF_CONTENT_TYPE,
    CONF_CREATE_BUTTON,
    CONF_ENABLED,
    CONF_METHOD,
    CONF_NAME,
    CONF_SLUG,
    CONF_TIMEOUT,
    CONF_URL,
    CONF_VERIFY_SSL,
    DEFAULT_AUTH_HEADER_NAME,
    DEFAULT_CONTENT_TYPE,
    DEFAULT_CREATE_BUTTON,
    DEFAULT_ENABLED,
    DEFAULT_METHOD,
    DEFAULT_TIMEOUT,
    DEFAULT_VERIFY_SSL,
    DOMAIN,
    SUBENTRY_TYPE_COMMAND,
)
from .file_loader import async_ensure_local_files_dir, is_local_file_bodies_enabled


def _format_admin_url_display(
    raw_url: str,
    config: dict[str, Any] | Any,
    *,
    max_length: int = 180,
) -> str:
    """Return scheme, host, and path for administrators with query string, fragment, and credentials stripped."""
    if not raw_url:
        return ""
    without_query = raw_url.split("?", 1)[0].split("#", 1)[0]
    return scrub_secrets(without_query, config, max_length=max_length)


def _serialize_sanitized_state(
    hass: HomeAssistant,
    runtime: RestlessRuntimeData,
    *,
    is_admin: bool = False,
) -> dict[str, Any]:
    """Serialize subentry commands and diagnostics with secrets and non-admin URLs omitted."""
    entry = runtime.entry
    admin_only = bool(entry.options.get(CONF_ADMIN_CONTROL_ONLY, False))
    allow_local_files = is_local_file_bodies_enabled(hass, entry)
    ent_reg = er.async_get(hass)

    commands: list[dict[str, Any]] = []
    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_TYPE_COMMAND:
            continue
        data = subentry.data
        slug = str(data.get(CONF_SLUG) or "")
        enabled = bool(data.get(CONF_ENABLED, DEFAULT_ENABLED))
        create_button = bool(data.get(CONF_CREATE_BUTTON, DEFAULT_CREATE_BUTTON))
        diag_dict = runtime.get_diagnostics(subentry.subentry_id).as_dict()
        if not is_admin:
            diag_dict["last_response_preview"] = None

        button_entity_id: str | None = None
        if enabled and create_button and slug:
            unique_id = f"{entry.entry_id}_{subentry.subentry_id}_button"
            button_entity_id = (
                ent_reg.async_get_entity_id("button", DOMAIN, unique_id)
                or f"button.{DOMAIN}_{slug}"
            )

        commands.append(
            {
                "subentry_id": subentry.subentry_id,
                "name": str(data.get(CONF_NAME) or subentry.title or slug),
                "slug": slug,
                "action": f"{DOMAIN}.{slug}" if slug else "",
                "enabled": enabled,
                "method": str(data.get(CONF_METHOD) or DEFAULT_METHOD).upper(),
                "url_display": (
                    _format_admin_url_display(
                        str(data.get(CONF_URL) or ""),
                        data,
                        max_length=180,
                    )
                    if is_admin
                    else ""
                ),
                "auth_type": str(data.get(CONF_AUTH_TYPE) or AUTH_NONE),
                "auth_header_name": str(
                    data.get(CONF_AUTH_HEADER_NAME) or DEFAULT_AUTH_HEADER_NAME
                ),
                "content_type": str(
                    data.get(CONF_CONTENT_TYPE) or DEFAULT_CONTENT_TYPE
                ),
                "verify_ssl": bool(data.get(CONF_VERIFY_SSL, DEFAULT_VERIFY_SSL)),
                "timeout": int(data.get(CONF_TIMEOUT, DEFAULT_TIMEOUT)),
                "create_button": create_button,
                "button_entity_id": button_entity_id,
                "diagnostics": diag_dict,
            }
        )

    commands.sort(key=lambda item: (not item["enabled"], item["name"].lower()))
    return {
        "entry_id": entry.entry_id,
        "title": entry.title,
        "settings": {
            CONF_ADMIN_CONTROL_ONLY: admin_only,
            CONF_ALLOW_LOCAL_FILE_BODIES: allow_local_files,
        },
        "commands": commands,
    }


@callback
def async_register_websocket_commands(hass: HomeAssistant) -> None:
    """Register RESTless WebSocket commands (accessible to normal household users)."""
    websocket_api.async_register_command(hass, ws_get_state)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_mutate)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/get_state",
    }
)
@websocket_api.async_response
async def ws_get_state(
    hass: HomeAssistant,
    connection: ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return sanitized RESTless commands and latest execution diagnostics."""
    runtime = get_active_runtime(hass)
    if runtime is None:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_NOT_FOUND,
            "RESTless integration is not loaded.",
        )
        return

    is_admin = bool(connection.user and connection.user.is_admin)
    connection.send_result(
        msg["id"],
        _serialize_sanitized_state(hass, runtime, is_admin=is_admin),
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/subscribe",
    }
)
@websocket_api.async_response
async def ws_subscribe(
    hass: HomeAssistant,
    connection: ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Subscribe to real-time command list and diagnostic updates."""
    runtime = get_active_runtime(hass)
    if runtime is None:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_NOT_FOUND,
            "RESTless integration is not loaded.",
        )
        return

    msg_id = msg["id"]

    @callback
    def _push_snapshot() -> None:
        active = get_active_runtime(hass)
        if active is None:
            return
        caller_is_admin = bool(connection.user and connection.user.is_admin)
        connection.send_message(
            websocket_api.event_message(
                msg_id,
                _serialize_sanitized_state(hass, active, is_admin=caller_is_admin),
            )
        )

    @callback
    def _unsub() -> None:
        runtime.ws_subscribers.discard(_push_snapshot)

    runtime.ws_subscribers.add(_push_snapshot)
    connection.subscriptions[msg_id] = _unsub
    connection.send_result(msg_id)
    _push_snapshot()


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/mutate",
        vol.Required("action"): str,
        vol.Optional("payload", default={}): dict,
    }
)
@websocket_api.async_response
async def ws_mutate(
    hass: HomeAssistant,
    connection: ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Execute a command trigger or update hub ACL settings with explicit server-side checks."""
    runtime = get_active_runtime(hass)
    if runtime is None:
        connection.send_error(
            msg["id"],
            websocket_api.ERR_NOT_FOUND,
            "RESTless integration is not loaded.",
        )
        return

    is_admin = bool(connection.user and connection.user.is_admin)
    admin_only = bool(runtime.entry.options.get(CONF_ADMIN_CONTROL_ONLY, False))
    action = str(msg.get("action") or "")
    payload = msg.get("payload") or {}

    if action == "set_admin_control_only":
        if not is_admin:
            connection.send_error(
                msg["id"],
                websocket_api.ERR_UNAUTHORIZED,
                "Only Home Assistant administrators can modify admin_control_only.",
            )
            return
        new_opts = {
            **dict(runtime.entry.options),
            CONF_ADMIN_CONTROL_ONLY: bool(payload.get(CONF_ADMIN_CONTROL_ONLY, False)),
        }
        hass.config_entries.async_update_entry(runtime.entry, options=new_opts)
        runtime.notify_ws_subscribers()
        connection.send_result(
            msg["id"],
            {"state": _serialize_sanitized_state(hass, runtime, is_admin=is_admin)},
        )
        return

    if action == "set_allow_local_file_bodies":
        if not is_admin:
            connection.send_error(
                msg["id"],
                websocket_api.ERR_UNAUTHORIZED,
                "Only Home Assistant administrators can modify allow_local_file_bodies.",
            )
            return
        allow_val = bool(payload.get(CONF_ALLOW_LOCAL_FILE_BODIES, False))
        if allow_val:
            await async_ensure_local_files_dir(hass)
        new_opts = {
            **dict(runtime.entry.options),
            CONF_ALLOW_LOCAL_FILE_BODIES: allow_val,
        }
        hass.config_entries.async_update_entry(runtime.entry, options=new_opts)
        runtime.notify_ws_subscribers()
        connection.send_result(
            msg["id"],
            {"state": _serialize_sanitized_state(hass, runtime, is_admin=is_admin)},
        )
        return

    if action == "trigger_command":
        if admin_only and not is_admin:
            connection.send_error(
                msg["id"],
                websocket_api.ERR_UNAUTHORIZED,
                "Administrator control lock is enabled for RESTless commands.",
            )
            return

        target_slug = str(payload.get("slug") or "").strip()
        target_sub_id = str(payload.get("subentry_id") or "").strip()
        raw_vars = payload.get("variables")
        variables = raw_vars if isinstance(raw_vars, dict) else {}

        matched_subentry = None
        for subentry in runtime.entry.subentries.values():
            if subentry.subentry_type != SUBENTRY_TYPE_COMMAND:
                continue
            if (target_sub_id and subentry.subentry_id == target_sub_id) or (
                target_slug and str(subentry.data.get(CONF_SLUG) or "") == target_slug
            ):
                matched_subentry = subentry
                break

        if matched_subentry is None:
            connection.send_error(
                msg["id"],
                websocket_api.ERR_NOT_FOUND,
                f"RESTless command '{target_slug or target_sub_id}' was not found.",
            )
            return

        if not bool(matched_subentry.data.get(CONF_ENABLED, DEFAULT_ENABLED)):
            connection.send_error(
                msg["id"],
                websocket_api.ERR_INVALID_FORMAT,
                f"RESTless command '{matched_subentry.title}' is currently disabled.",
            )
            return

        try:
            response = await async_execute_command(
                hass,
                matched_subentry,
                variables=variables,
            )
        except HomeAssistantError as err:
            connection.send_error(
                msg["id"],
                websocket_api.ERR_HOME_ASSISTANT_ERROR,
                str(err),
            )
            return

        connection.send_result(
            msg["id"],
            {
                "response": response,
                "state": _serialize_sanitized_state(hass, runtime, is_admin=is_admin),
            },
        )
        return

    connection.send_error(
        msg["id"],
        websocket_api.ERR_INVALID_FORMAT,
        f"Unsupported action '{action}'.",
    )
