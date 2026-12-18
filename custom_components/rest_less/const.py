"""Constants for the RESTless Home Assistant custom integration."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "rest_less"
VERSION: Final = "1.0.5"
CARD_SLUG: Final = "rest-less"

HUB_UNIQUE_ID: Final = "rest_less_hub"
HUB_TITLE: Final = "RESTless"
SUBENTRY_TYPE_COMMAND: Final = "command"

STATIC_URL_BASE: Final = f"/{DOMAIN}_static"
FRONTEND_SCRIPT_URL: Final = f"{STATIC_URL_BASE}/{CARD_SLUG}.js?v={VERSION}"

SIGNAL_DIAG_PREFIX: Final = f"{DOMAIN}_diag_"

# ConfigSubentry ("command") data keys
CONF_NAME: Final = "name"
CONF_SLUG: Final = "slug"
CONF_ENABLED: Final = "enabled"
CONF_METHOD: Final = "method"
CONF_URL: Final = "url"
CONF_AUTH_TYPE: Final = "auth_type"
CONF_AUTH_USERNAME: Final = "auth_username"
CONF_AUTH_PASSWORD: Final = "auth_password"
CONF_AUTH_TOKEN: Final = "auth_token"
CONF_AUTH_HEADER_NAME: Final = "auth_header_name"
CONF_HEADERS: Final = "headers"
CONF_CONTENT_TYPE: Final = "content_type"
CONF_PAYLOAD: Final = "payload"
CONF_VERIFY_SSL: Final = "verify_ssl"
CONF_TIMEOUT: Final = "timeout"
CONF_CREATE_BUTTON: Final = "create_button"

# Ephemeral ConfigSubentryFlow UI keys
CONF_CURL_COMMAND: Final = "curl_command"
CONF_IMPORT_AS_DISABLED: Final = "import_as_disabled"
CONF_TEST_BEFORE_SAVE: Final = "test_before_save"
CONF_TEST_NEXT_ACTION: Final = "next_action"

# Hub option keys
CONF_ADMIN_CONTROL_ONLY: Final = "admin_control_only"
CONF_ALLOW_LOCAL_FILE_BODIES: Final = "allow_local_file_bodies"
LOCAL_FILES_DIR_NAME: Final = "rest_less_files"

# HTTP methods
HTTP_METHODS: Final[tuple[str, ...]] = (
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
)

# Authentication types
AUTH_NONE: Final = "none"
AUTH_BEARER: Final = "bearer"
AUTH_BASIC: Final = "basic"
AUTH_API_KEY: Final = "api_key"
AUTH_TYPES: Final[tuple[str, ...]] = (
    AUTH_NONE,
    AUTH_BEARER,
    AUTH_BASIC,
    AUTH_API_KEY,
)

# Content-Type presets (custom values also accepted)
CONTENT_TYPE_PRESETS: Final[tuple[str, ...]] = (
    "application/json",
    "application/x-www-form-urlencoded",
    "text/plain",
    "application/xml",
    "application/octet-stream",
)

# Defaults & bounds
DEFAULT_ALLOW_LOCAL_FILE_BODIES: Final = False
DEFAULT_ENABLED: Final = True
DEFAULT_METHOD: Final = "POST"
DEFAULT_AUTH_TYPE: Final = AUTH_NONE
DEFAULT_AUTH_HEADER_NAME: Final = "X-API-Key"
DEFAULT_CONTENT_TYPE: Final = "application/json"
DEFAULT_VERIFY_SSL: Final = True
DEFAULT_TIMEOUT: Final = 10
MIN_TIMEOUT: Final = 1
MAX_TIMEOUT: Final = 120
DEFAULT_CREATE_BUTTON: Final = True
DEFAULT_IMPORT_AS_DISABLED: Final = True

MAX_LOCAL_FILE_BYTES: Final = 1_048_576
MAX_ERROR_LENGTH: Final = 255
TEST_PREVIEW_MAX_CHARS: Final = 500

SECRET_SUBENTRY_KEYS: Final[frozenset[str]] = frozenset(
    {
        CONF_AUTH_PASSWORD,
        CONF_AUTH_TOKEN,
    }
)
