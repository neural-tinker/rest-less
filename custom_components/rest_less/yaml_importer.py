"""Strictly read-only configuration.yaml and packages scanner for RESTless."""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import dataclass
import json
import os
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import slugify
from homeassistant.util.yaml import Secrets, load_yaml

from .const import (
    AUTH_BASIC,
    AUTH_BEARER,
    AUTH_NONE,
    CONF_AUTH_HEADER_NAME,
    CONF_AUTH_PASSWORD,
    CONF_AUTH_TOKEN,
    CONF_AUTH_TYPE,
    CONF_AUTH_USERNAME,
    CONF_CONTENT_TYPE,
    CONF_CREATE_BUTTON,
    CONF_ENABLED,
    CONF_HEADERS,
    CONF_METHOD,
    CONF_NAME,
    CONF_PAYLOAD,
    CONF_SLUG,
    CONF_TIMEOUT,
    CONF_URL,
    CONF_VERIFY_SSL,
    DEFAULT_AUTH_HEADER_NAME,
    DEFAULT_CONTENT_TYPE,
    DEFAULT_CREATE_BUTTON,
    DEFAULT_TIMEOUT,
    DEFAULT_VERIFY_SSL,
    HTTP_METHODS,
    MAX_TIMEOUT,
    MIN_TIMEOUT,
)


@dataclass(frozen=True, slots=True)
class DiscoveredYamlCommand:
    """Single legacy `rest_command` discovered in `configuration.yaml` or a package."""

    slug: str
    source: str
    data: dict[str, Any]


@dataclass(frozen=True, slots=True)
class YamlScanResult:
    """Summary of a read-only `configuration.yaml` + `packages` scan."""

    discovered: list[DiscoveredYamlCommand]
    skipped_slugs: list[str]


def _load_configuration_yaml_readonly(config_path: str) -> dict[str, Any]:
    """Load `configuration.yaml` read-only via Home Assistant's native YAML & Secrets loader."""
    if not os.path.isfile(config_path):
        return {}
    secrets = Secrets(Path(config_path).parent)
    loaded = load_yaml(config_path, secrets)
    if isinstance(loaded, dict):
        return loaded
    return {}


def _friendly_name_from_slug(raw_slug: str) -> str:
    parts = [p for p in raw_slug.replace("-", "_").split("_") if p]
    if not parts:
        return "Imported Command"
    return " ".join(part.capitalize() for part in parts)


def _normalize_legacy_rest_command(
    raw_slug: str,
    raw_cfg: Mapping[str, Any],
    *,
    enabled: bool = False,
) -> dict[str, Any] | None:
    """Convert a legacy `rest_command.<slug>` mapping into a RESTless subentry payload."""
    normalized_slug = slugify(raw_slug)
    if not normalized_slug:
        return None

    raw_url = raw_cfg.get("url")
    if raw_url is None or not str(raw_url).strip():
        return None
    url = str(raw_url).strip()

    # Legacy Home Assistant `rest_command` defaults `method` to GET when omitted
    raw_method = str(raw_cfg.get("method") or "GET").strip().upper()
    method = raw_method if raw_method in HTTP_METHODS else "GET"

    auth_type = AUTH_NONE
    auth_username = ""
    auth_password = ""
    auth_token = ""

    raw_headers = raw_cfg.get("headers")
    headers: dict[str, str] = {}
    extracted_content_type: str | None = None

    if isinstance(raw_headers, Mapping):
        for h_key, h_val in raw_headers.items():
            key_str = str(h_key).strip()
            val_str = "" if h_val is None else str(h_val).strip()
            if not key_str:
                continue
            lower_key = key_str.lower()
            if lower_key == "authorization" and val_str.lower().startswith("bearer "):
                token_val = val_str[7:].strip()
                if token_val:
                    auth_type = AUTH_BEARER
                    auth_token = token_val
                    continue
            if lower_key == "content-type":
                if val_str:
                    extracted_content_type = val_str
                continue
            headers[key_str] = val_str

    # Legacy `rest_command` username/password Basic Auth takes precedence when defined
    raw_username = raw_cfg.get("username")
    raw_password = raw_cfg.get("password")
    if raw_username is not None and str(raw_username) != "":
        auth_type = AUTH_BASIC
        auth_username = str(raw_username)
        auth_password = "" if raw_password is None else str(raw_password)
        auth_token = ""

    explicit_ct = raw_cfg.get("content_type")
    if explicit_ct is not None and str(explicit_ct).strip():
        content_type = str(explicit_ct).strip()
    elif extracted_content_type:
        content_type = extracted_content_type
    else:
        content_type = DEFAULT_CONTENT_TYPE

    raw_payload = raw_cfg.get("payload")
    if raw_payload is None:
        payload = ""
    elif isinstance(raw_payload, (dict, list)):
        payload = json.dumps(raw_payload)
    else:
        payload = str(raw_payload)

    verify_ssl = bool(raw_cfg.get("verify_ssl", DEFAULT_VERIFY_SSL))

    raw_timeout = raw_cfg.get("timeout", DEFAULT_TIMEOUT)
    try:
        timeout = int(float(raw_timeout))
    except (TypeError, ValueError):
        timeout = DEFAULT_TIMEOUT
    timeout = max(MIN_TIMEOUT, min(MAX_TIMEOUT, timeout))

    return {
        CONF_NAME: _friendly_name_from_slug(normalized_slug),
        CONF_SLUG: normalized_slug,
        CONF_ENABLED: enabled,
        CONF_METHOD: method,
        CONF_URL: url,
        CONF_AUTH_TYPE: auth_type,
        CONF_AUTH_USERNAME: auth_username,
        CONF_AUTH_PASSWORD: auth_password,
        CONF_AUTH_TOKEN: auth_token,
        CONF_AUTH_HEADER_NAME: DEFAULT_AUTH_HEADER_NAME,
        CONF_HEADERS: headers,
        CONF_CONTENT_TYPE: content_type,
        CONF_PAYLOAD: payload,
        CONF_VERIFY_SSL: verify_ssl,
        CONF_TIMEOUT: timeout,
        CONF_CREATE_BUTTON: DEFAULT_CREATE_BUTTON,
    }


async def async_scan_yaml_rest_commands(
    hass: HomeAssistant,
    existing_slugs: Collection[str],
) -> YamlScanResult:
    """Scan `configuration.yaml` and `homeassistant.packages` read-only for `rest_command` entries."""
    config_path = hass.config.path("configuration.yaml")
    try:
        root_cfg = await hass.async_add_executor_job(
            _load_configuration_yaml_readonly,
            config_path,
        )
    except HomeAssistantError:
        raise
    except Exception as err:
        raise HomeAssistantError(f"Failed to read configuration.yaml: {err}") from err

    known_slugs = {slugify(s) for s in existing_slugs if s}
    seen_in_scan: set[str] = set()
    discovered: list[DiscoveredYamlCommand] = []
    skipped_slugs: list[str] = []

    def _collect_block(block: Any, source_label: str) -> None:
        if not isinstance(block, Mapping):
            return
        for raw_key, raw_entry in block.items():
            if not isinstance(raw_entry, Mapping):
                continue
            cand_slug = slugify(str(raw_key))
            if not cand_slug:
                continue
            if cand_slug in known_slugs or cand_slug in seen_in_scan:
                if cand_slug not in skipped_slugs:
                    skipped_slugs.append(cand_slug)
                continue
            normalized = _normalize_legacy_rest_command(cand_slug, raw_entry, enabled=False)
            if normalized is None:
                continue
            seen_in_scan.add(cand_slug)
            discovered.append(
                DiscoveredYamlCommand(
                    slug=cand_slug,
                    source=source_label,
                    data=normalized,
                )
            )

    # 1. Top-level `rest_command:`
    _collect_block(root_cfg.get("rest_command"), "configuration.yaml")

    # 2. Nested `homeassistant.packages.<pkg>.rest_command:`
    ha_section = root_cfg.get("homeassistant")
    if isinstance(ha_section, Mapping):
        packages = ha_section.get("packages")
        if isinstance(packages, Mapping):
            for pkg_name, pkg_cfg in packages.items():
                if isinstance(pkg_cfg, Mapping) and "rest_command" in pkg_cfg:
                    _collect_block(pkg_cfg.get("rest_command"), f"package:{pkg_name}")

    return YamlScanResult(discovered=discovered, skipped_slugs=skipped_slugs)
