"""Optional ButtonEntity platform per enabled RESTless command."""

from __future__ import annotations

from typing import Any

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .command_runner import RestlessRuntimeData, async_execute_command
from .const import (
    CONF_CREATE_BUTTON,
    CONF_ENABLED,
    CONF_METHOD,
    CONF_NAME,
    CONF_SLUG,
    DEFAULT_CREATE_BUTTON,
    DEFAULT_ENABLED,
    DEFAULT_METHOD,
    DOMAIN,
    SIGNAL_DIAG_PREFIX,
    SUBENTRY_TYPE_COMMAND,
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Set up optional RESTless command button entities from enabled subentries."""
    runtime: RestlessRuntimeData = entry.runtime_data
    runtime.add_button_entities = async_add_entities

    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_TYPE_COMMAND:
            continue
        if not bool(subentry.data.get(CONF_ENABLED, DEFAULT_ENABLED)):
            continue
        if not bool(subentry.data.get(CONF_CREATE_BUTTON, DEFAULT_CREATE_BUTTON)):
            continue
        if subentry.subentry_id in runtime.button_entities:
            continue

        button = RestlessCommandButton(entry, subentry, runtime)
        runtime.button_entities[subentry.subentry_id] = button
        async_add_entities([button], config_subentry_id=subentry.subentry_id)


class RestlessCommandButton(ButtonEntity):
    """Dashboard button triggering an outbound RESTless command and exposing diagnostics."""

    _attr_has_entity_name = False
    _attr_should_poll = False
    _attr_icon = "mdi:api"

    def __init__(
        self,
        entry: ConfigEntry,
        subentry: ConfigSubentry,
        runtime: RestlessRuntimeData,
    ) -> None:
        """Initialize the RESTless command button."""
        self._entry = entry
        self._subentry = subentry
        self._runtime = runtime
        slug = str(subentry.data.get(CONF_SLUG) or "command")

        self._attr_unique_id = f"{entry.entry_id}_{subentry.subentry_id}_button"
        self._attr_name = str(subentry.data.get(CONF_NAME) or slug)
        self.entity_id = f"button.{DOMAIN}_{slug}"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Return live diagnostic attributes from the most recent execution."""
        diag = self._runtime.get_diagnostics(self._subentry.subentry_id)
        return {
            "last_triggered": diag.last_triggered,
            "last_status_code": diag.last_status_code,
            "last_duration_ms": diag.last_duration_ms,
            "last_error": diag.last_error,
            "method": str(self._subentry.data.get(CONF_METHOD) or DEFAULT_METHOD).upper(),
        }

    async def async_added_to_hass(self) -> None:
        """Subscribe to diagnostic updates for this command subentry."""
        await super().async_added_to_hass()
        signal = f"{SIGNAL_DIAG_PREFIX}{self._subentry.subentry_id}"
        self.async_on_remove(
            async_dispatcher_connect(self.hass, signal, self._handle_diag_update)
        )

    @callback
    def _handle_diag_update(self) -> None:
        """Write updated diagnostic attributes to the Home Assistant state machine."""
        if self.hass is not None and self.entity_id:
            self.async_write_ha_state()

    @callback
    def update_from_subentry(self, subentry: ConfigSubentry) -> None:
        """Refresh entity metadata in place when a command subentry is edited."""
        self._subentry = subentry
        slug = str(subentry.data.get(CONF_SLUG) or "command")
        self._attr_name = str(subentry.data.get(CONF_NAME) or slug)
        if self.hass is not None and self.entity_id:
            self.async_write_ha_state()

    async def async_press(self) -> None:
        """Trigger the outbound REST command with empty template variables."""
        await async_execute_command(self.hass, self._subentry, variables={})
