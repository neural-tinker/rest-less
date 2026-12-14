"""Sandboxed, non-blocking local file-body loader for RESTless."""

from __future__ import annotations

from pathlib import Path
import stat

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from .const import (
    CONF_ALLOW_LOCAL_FILE_BODIES,
    DEFAULT_ALLOW_LOCAL_FILE_BODIES,
    DOMAIN,
    LOCAL_FILES_DIR_NAME,
    MAX_LOCAL_FILE_BYTES,
)


def _resolve_hub_entry(
    hass: HomeAssistant,
    entry: ConfigEntry | None = None,
) -> ConfigEntry | None:
    """Locate the active single-instance RESTless parent `ConfigEntry`."""
    if entry is not None:
        return entry

    domain_data = hass.data.get(DOMAIN)
    if isinstance(domain_data, dict):
        runtime = domain_data.get("runtime")
        runtime_entry = getattr(runtime, "entry", None)
        if isinstance(runtime_entry, ConfigEntry):
            return runtime_entry

    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def is_local_file_bodies_enabled(
    hass: HomeAssistant,
    entry: ConfigEntry | None = None,
) -> bool:
    """Return True when `allow_local_file_bodies` is enabled on the RESTless hub."""
    resolved = _resolve_hub_entry(hass, entry)
    if resolved is None:
        return DEFAULT_ALLOW_LOCAL_FILE_BODIES

    if CONF_ALLOW_LOCAL_FILE_BODIES in resolved.options:
        return bool(resolved.options[CONF_ALLOW_LOCAL_FILE_BODIES])
    return bool(
        resolved.data.get(
            CONF_ALLOW_LOCAL_FILE_BODIES,
            DEFAULT_ALLOW_LOCAL_FILE_BODIES,
        )
    )


def _ensure_local_files_dir_sync(config_dir: str) -> Path:
    """Create `<config_dir>/rest_less_files` if missing and return its resolved `Path`."""
    sandbox_dir = Path(config_dir, LOCAL_FILES_DIR_NAME)
    sandbox_dir.mkdir(parents=True, exist_ok=True)
    return sandbox_dir.resolve()


async def async_ensure_local_files_dir(hass: HomeAssistant) -> Path:
    """Ensure `<config_dir>/rest_less_files` exists without blocking the event loop."""
    return await hass.async_add_executor_job(
        _ensure_local_files_dir_sync,
        hass.config.config_dir,
    )


def validate_relative_file_reference(raw_rel_path: str) -> str:
    """Validate an `@`-stripped path strictly as a non-hidden relative path."""
    rel_path = raw_rel_path.strip()
    if not rel_path:
        raise HomeAssistantError(
            f"Local file path after '@' cannot be empty; specify a relative path inside '{LOCAL_FILES_DIR_NAME}'."
        )

    if "\x00" in rel_path:
        raise HomeAssistantError("Local file path contains an invalid null byte.")

    if rel_path.startswith("~"):
        raise HomeAssistantError(
            f"Home-relative '~' paths are not allowed; use a relative path inside '{LOCAL_FILES_DIR_NAME}'."
        )

    if "\\" in rel_path:
        raise HomeAssistantError(
            f"Backslashes are not allowed in local file paths; use forward-slash relative paths inside '{LOCAL_FILES_DIR_NAME}'."
        )

    if (
        rel_path.startswith("/")
        or Path(rel_path).is_absolute()
        or (len(rel_path) >= 2 and rel_path[1] == ":")
    ):
        raise HomeAssistantError(
            f"Absolute file paths are not allowed; use a relative path inside '{LOCAL_FILES_DIR_NAME}'."
        )

    segments = rel_path.split("/")
    if any(seg == "" for seg in segments):
        raise HomeAssistantError(
            f"Local file path '{rel_path}' must point to a regular file inside '{LOCAL_FILES_DIR_NAME}'."
        )

    for part in (*segments, *Path(rel_path).parts):
        if part.startswith("."):
            raise HomeAssistantError(
                f"Hidden files and '..' traversal segments are not allowed in '{LOCAL_FILES_DIR_NAME}' paths."
            )

    return rel_path


def _load_sandboxed_file_sync(
    config_dir: str,
    rel_path: str,
    max_bytes: int,
) -> bytes:
    """Resolve symlinks, verify regular-file & byte-size bounds, and read raw bytes."""
    allowed_root = Path(config_dir, LOCAL_FILES_DIR_NAME).resolve()
    candidate = allowed_root / rel_path

    # Check non-strict resolution first so even broken external symlinks cannot probe outside paths.
    try:
        unstrict_target = candidate.resolve(strict=False)
    except (OSError, RuntimeError) as err:
        raise HomeAssistantError(
            f"Unable to resolve local file '{rel_path}' inside '{LOCAL_FILES_DIR_NAME}'."
        ) from err

    if not unstrict_target.is_relative_to(allowed_root) or unstrict_target == allowed_root:
        raise HomeAssistantError(
            f"Local file path '{rel_path}' resolves outside '{LOCAL_FILES_DIR_NAME}'."
        )

    if not allowed_root.exists() or not allowed_root.is_dir():
        raise HomeAssistantError(
            f"Local file '{rel_path}' was not found inside '{LOCAL_FILES_DIR_NAME}'."
        )

    try:
        target = candidate.resolve(strict=True)
    except FileNotFoundError as err:
        raise HomeAssistantError(
            f"Local file '{rel_path}' was not found inside '{LOCAL_FILES_DIR_NAME}'."
        ) from err
    except (OSError, RuntimeError) as err:
        raise HomeAssistantError(
            f"Unable to resolve local file '{rel_path}' inside '{LOCAL_FILES_DIR_NAME}'."
        ) from err

    if not target.is_relative_to(allowed_root) or target == allowed_root:
        raise HomeAssistantError(
            f"Local file path '{rel_path}' resolves outside '{LOCAL_FILES_DIR_NAME}'."
        )

    try:
        file_stat = target.stat()
    except OSError as err:
        raise HomeAssistantError(
            f"Unable to inspect local file '{rel_path}' inside '{LOCAL_FILES_DIR_NAME}'."
        ) from err

    if not stat.S_ISREG(file_stat.st_mode):
        raise HomeAssistantError(
            f"Local file '{rel_path}' must be a regular file inside '{LOCAL_FILES_DIR_NAME}'."
        )

    if file_stat.st_size > max_bytes:
        raise HomeAssistantError(
            f"Local file '{rel_path}' is {file_stat.st_size} bytes, exceeding the {max_bytes}-byte limit."
        )

    try:
        raw_bytes = target.read_bytes()
    except OSError as err:
        raise HomeAssistantError(
            f"Unable to read local file '{rel_path}' inside '{LOCAL_FILES_DIR_NAME}'."
        ) from err

    if len(raw_bytes) > max_bytes:
        raise HomeAssistantError(
            f"Local file '{rel_path}' is {len(raw_bytes)} bytes, exceeding the {max_bytes}-byte limit."
        )

    return raw_bytes


async def async_load_local_file_body(
    hass: HomeAssistant,
    rendered_payload: str,
    *,
    entry: ConfigEntry | None = None,
    max_bytes: int = MAX_LOCAL_FILE_BYTES,
) -> bytes:
    """Validate and load an `@`-prefixed command body as raw bytes off the event loop."""
    if not is_local_file_bodies_enabled(hass, entry):
        raise HomeAssistantError(
            f"Local file bodies ('@' paths) are disabled in RESTless settings. "
            f"Enable 'Allow local file bodies ({LOCAL_FILES_DIR_NAME})' to send files from '{LOCAL_FILES_DIR_NAME}'."
        )

    raw_ref = rendered_payload[1:] if rendered_payload.startswith("@") else rendered_payload
    rel_path = validate_relative_file_reference(raw_ref)
    return await hass.async_add_executor_job(
        _load_sandboxed_file_sync,
        hass.config.config_dir,
        rel_path,
        max_bytes,
    )
