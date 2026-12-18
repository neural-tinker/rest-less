"""The RESTless - UI-Managed Outbound REST Commands integration."""

from __future__ import annotations

from contextlib import suppress
from pathlib import Path
import shutil

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.const import Platform
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
)
from homeassistant.helpers import config_validation as cv, entity_registry as er
from homeassistant.helpers.service import async_set_service_schema
from homeassistant.helpers.typing import ConfigType

from .button import RestlessCommandButton
from .command_runner import RestlessRuntimeData, async_execute_command
from .const import (
    CARD_SLUG,
    CONF_CREATE_BUTTON,
    CONF_ENABLED,
    CONF_METHOD,
    CONF_NAME,
    CONF_SLUG,
    DEFAULT_CREATE_BUTTON,
    DEFAULT_ENABLED,
    DEFAULT_METHOD,
    DOMAIN,
    FRONTEND_SCRIPT_URL,
    STATIC_URL_BASE,
    SUBENTRY_TYPE_COMMAND,
)
from .file_loader import async_ensure_local_files_dir, is_local_file_bodies_enabled
from .websocket_api import async_register_websocket_commands

PLATFORMS: list[Platform] = [Platform.BUTTON]
_ROUTES_REGISTERED_KEY = f"{DOMAIN}_routes_registered"

CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)


async def _async_register_lovelace_resource(hass: HomeAssistant) -> bool:
    """Register or update `/rest_less_static/rest-less.js` in Lovelace storage resources."""
    lovelace_data = hass.data.get(LOVELACE_DATA)
    resources = getattr(lovelace_data, "resources", None)
    if resources is None or not hasattr(resources, "async_create_item"):
        return False

    if not getattr(resources, "loaded", False):
        await resources.async_load()
        resources.loaded = True

    canonical_base = f"{STATIC_URL_BASE}/{CARD_SLUG}.js"
    matches = [
        item
        for item in (resources.async_items() or [])
        if str(item.get("url") or "").split("?", 1)[0].rstrip("/") == canonical_base
    ]

    if not matches:
        await resources.async_create_item(
            {"res_type": "module", "url": FRONTEND_SCRIPT_URL}
        )
    else:
        primary = matches[0]
        if (
            primary.get("url") != FRONTEND_SCRIPT_URL
            or primary.get("type") != "module"
        ):
            await resources.async_update_item(
                primary["id"],
                {"res_type": "module", "url": FRONTEND_SCRIPT_URL},
            )
        for duplicate in matches[1:]:
            with suppress(Exception):
                await resources.async_delete_item(duplicate["id"])
    return True


async def _async_unregister_lovelace_resource(hass: HomeAssistant) -> None:
    """Remove any `/rest_less_static/rest-less.js` entries from Lovelace storage resources."""
    lovelace_data = hass.data.get(LOVELACE_DATA)
    resources = getattr(lovelace_data, "resources", None)
    if resources is None or not hasattr(resources, "async_delete_item"):
        return

    if not getattr(resources, "loaded", False):
        await resources.async_load()
        resources.loaded = True

    canonical_base = f"{STATIC_URL_BASE}/{CARD_SLUG}.js"
    for item in list(resources.async_items() or []):
        if str(item.get("url") or "").split("?", 1)[0].rstrip("/") == canonical_base:
            with suppress(Exception):
                await resources.async_delete_item(item["id"])


async def _async_ensure_frontend_and_ws(hass: HomeAssistant) -> None:
    """Register static frontend bundle path, WebSocket commands, and Lovelace resources."""
    if not hass.data.get(_ROUTES_REGISTERED_KEY):
        frontend_dir = Path(__file__).parent / "frontend"
        if hasattr(hass, "http") and hass.http is not None:
            await hass.http.async_register_static_paths(
                [
                    StaticPathConfig(
                        STATIC_URL_BASE,
                        str(frontend_dir),
                        cache_headers=False,
                    )
                ]
            )
        async_register_websocket_commands(hass)
        hass.data[_ROUTES_REGISTERED_KEY] = True

    await _async_register_lovelace_resource(hass)
    if "frontend" in hass.config.components or LOVELACE_DATA in hass.data:
        with suppress(Exception):
            frontend.add_extra_js_url(hass, FRONTEND_SCRIPT_URL)


def _build_service_ui_description(subentry: ConfigSubentry) -> dict[str, object]:
    """Build Automation UI schema metadata for a dynamically registered `restless.<slug>` action."""
    slug = str(subentry.data.get(CONF_SLUG) or "command")
    friendly_name = str(subentry.data.get(CONF_NAME) or subentry.title or slug)
    method = str(subentry.data.get(CONF_METHOD) or DEFAULT_METHOD).upper()
    return {
        "name": friendly_name,
        "description": (
            f"Execute outbound {method} command '{friendly_name}' (`{DOMAIN}.{slug}`). "
            "Pass arbitrary template variables in action data to render Jinja2 placeholders in URL, headers, and payload."
        ),
        "fields": {},
    }


def _make_service_handler(
    hass: HomeAssistant,
    entry: ConfigEntry,
    subentry_id: str,
):
    """Create a dynamic service handler bound to `subentry_id` on `entry`."""

    async def _async_handle_service(call: ServiceCall) -> ServiceResponse:
        current_sub = entry.subentries.get(subentry_id)
        if current_sub is None:
            return {"status": 0, "content": "", "json": None}
        return await async_execute_command(
            hass,
            current_sub,
            variables=dict(call.data),
        )

    return _async_handle_service


async def async_reconcile_subentries(
    hass: HomeAssistant,
    entry: ConfigEntry,
) -> None:
    """Reconcile dynamic `restless.<slug>` services and optional button entities."""
    runtime: RestlessRuntimeData = entry.runtime_data

    desired_services: dict[str, ConfigSubentry] = {}
    desired_buttons: dict[str, ConfigSubentry] = {}
    current_subentry_slugs: dict[str, str] = {}
    valid_subentry_ids: set[str] = set()

    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_TYPE_COMMAND:
            continue
        valid_subentry_ids.add(subentry.subentry_id)
        slug = str(subentry.data.get(CONF_SLUG) or "").strip()
        current_subentry_slugs[subentry.subentry_id] = slug
        enabled = bool(subentry.data.get(CONF_ENABLED, DEFAULT_ENABLED))
        if not enabled or not slug:
            continue

        desired_services[slug] = subentry
        if bool(subentry.data.get(CONF_CREATE_BUTTON, DEFAULT_CREATE_BUTTON)):
            desired_buttons[subentry.subentry_id] = subentry

    # 1. Remove stale, renamed, disabled, or deleted services immediately
    for old_slug, old_sub_id in list(runtime.registered_services.items()):
        target_sub = desired_services.get(old_slug)
        if target_sub is None or target_sub.subentry_id != old_sub_id:
            if hass.services.has_service(DOMAIN, old_slug):
                hass.services.async_remove(DOMAIN, old_slug)
            runtime.registered_services.pop(old_slug, None)

    # 2. Register new or updated enabled services & update Automation UI descriptions
    for slug, subentry in desired_services.items():
        handler = _make_service_handler(hass, entry, subentry.subentry_id)
        hass.services.async_register(
            DOMAIN,
            slug,
            handler,
            supports_response=SupportsResponse.OPTIONAL,
        )
        async_set_service_schema(
            hass,
            DOMAIN,
            slug,
            _build_service_ui_description(subentry),
        )
        runtime.registered_services[slug] = subentry.subentry_id

    # 3. Clean diagnostics for deleted subentries
    for diag_sub_id in list(runtime.diagnostics):
        if diag_sub_id not in valid_subentry_ids:
            runtime.diagnostics.pop(diag_sub_id, None)

    # 4. Reconcile optional button entities dynamically (preserving user entity ID renames)
    ent_reg = er.async_get(hass)
    prev_subentry_slugs = runtime.subentry_slugs
    for sub_id, button_entity in list(runtime.button_entities.items()):
        if sub_id not in desired_buttons:
            runtime.button_entities.pop(sub_id, None)
            unique_id = f"{entry.entry_id}_{sub_id}_button"
            with suppress(Exception):
                await button_entity.async_remove(force_remove=True)
            reg_entity_id = ent_reg.async_get_entity_id("button", DOMAIN, unique_id)
            if reg_entity_id:
                ent_reg.async_remove(reg_entity_id)
        else:
            updated_sub = desired_buttons[sub_id]
            new_slug = str(updated_sub.data.get(CONF_SLUG) or "command").strip() or "command"
            old_slug = prev_subentry_slugs.get(sub_id)
            if old_slug and old_slug != new_slug:
                old_default_entity_id = f"button.{DOMAIN}_{old_slug}"
                expected_entity_id = f"button.{DOMAIN}_{new_slug}"
                unique_id = f"{entry.entry_id}_{sub_id}_button"
                reg_entity_id = ent_reg.async_get_entity_id("button", DOMAIN, unique_id)
                if (
                    reg_entity_id == old_default_entity_id
                    and ent_reg.async_get(expected_entity_id) is None
                ):
                    ent_reg.async_update_entity(
                        reg_entity_id,
                        new_entity_id=expected_entity_id,
                    )
            button_entity.update_from_subentry(updated_sub)

    if runtime.add_button_entities is not None:
        for sub_id, subentry in desired_buttons.items():
            if sub_id not in runtime.button_entities:
                new_btn = RestlessCommandButton(entry, subentry, runtime)
                runtime.button_entities[sub_id] = new_btn
                runtime.add_button_entities([new_btn], config_subentry_id=sub_id)

    runtime.subentry_slugs = current_subentry_slugs
    runtime.notify_ws_subscribers()


async def _async_entry_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reconcile services and button entities whenever subentries or options change."""
    if is_local_file_bodies_enabled(hass, entry):
        await async_ensure_local_files_dir(hass)
    await async_reconcile_subentries(hass, entry)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up the RESTless domain namespace."""
    hass.data.setdefault(DOMAIN, {})
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up RESTless from the parent UI config entry."""
    await _async_ensure_frontend_and_ws(hass)

    if is_local_file_bodies_enabled(hass, entry):
        await async_ensure_local_files_dir(hass)

    runtime = RestlessRuntimeData(entry=entry)
    entry.runtime_data = runtime
    hass.data.setdefault(DOMAIN, {})["runtime"] = runtime

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await async_reconcile_subentries(hass, entry)
    entry.async_on_unload(entry.add_update_listener(_async_entry_updated))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload platforms and remove all dynamically registered `restless.<slug>` services."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)

    runtime: RestlessRuntimeData | None = getattr(entry, "runtime_data", None)
    if isinstance(runtime, RestlessRuntimeData):
        for slug in list(runtime.registered_services):
            if hass.services.has_service(DOMAIN, slug):
                hass.services.async_remove(DOMAIN, slug)
        runtime.registered_services.clear()
        runtime.subentry_slugs.clear()
        runtime.button_entities.clear()
        runtime.ws_subscribers.clear()

    domain_data = hass.data.get(DOMAIN)
    if isinstance(domain_data, dict):
        domain_data.pop("runtime", None)

    return unload_ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Clean up Lovelace resources and any `.storage/restless*` artifacts on delete."""
    extra_urls = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    if hasattr(extra_urls, "discard"):
        extra_urls.discard(FRONTEND_SCRIPT_URL)

    await _async_unregister_lovelace_resource(hass)

    storage_file = Path(hass.config.path(".storage", DOMAIN))
    media_dir = Path(hass.config.path(".storage", f"{DOMAIN}_media"))
    if storage_file.is_file() or media_dir.is_dir():
        await hass.async_add_executor_job(
            _remove_optional_storage_paths,
            storage_file,
            media_dir,
        )


def _remove_optional_storage_paths(storage_file: Path, media_dir: Path) -> None:
    """Delete any optional `.storage/restless*` files cleanly off the event loop."""
    with suppress(FileNotFoundError):
        storage_file.unlink()
    if media_dir.is_dir():
        shutil.rmtree(media_dir, ignore_errors=True)
