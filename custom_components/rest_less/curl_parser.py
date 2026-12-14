"""Pure-Python, zero-dependency cURL command parser for RESTless."""

from __future__ import annotations

import base64
import binascii
import math
import re
import shlex
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from homeassistant.util import slugify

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
    DEFAULT_ENABLED,
    DEFAULT_TIMEOUT,
    DEFAULT_VERIFY_SSL,
    HTTP_METHODS,
    MAX_TIMEOUT,
    MIN_TIMEOUT,
)


class CurlParseError(ValueError):
    """Raised when a raw cURL string cannot be parsed into an HTTP command."""


def _strip_line_continuations(raw: str) -> str:
    """Collapse unquoted/double-quoted shell backslash-newline continuations cleanly."""
    normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
    out: list[str] = []
    in_single = False
    in_double = False
    i = 0
    length = len(normalized)

    while i < length:
        ch = normalized[i]
        if ch == "'" and not in_double:
            in_single = not in_single
            out.append(ch)
            i += 1
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            out.append(ch)
            i += 1
            continue
        if ch == "\\" and not in_single:
            # Collapse `\` followed by optional horizontal spaces and a newline
            j = i + 1
            while j < length and normalized[j] in (" ", "\t"):
                j += 1
            if j < length and normalized[j] == "\n":
                if not in_double:
                    out.append(" ")
                i = j + 1
                continue
            if i + 1 < length:
                out.append(ch)
                out.append(normalized[i + 1])
                i += 2
                continue
        out.append(ch)
        i += 1

    return "".join(out).strip()


def _infer_name_and_slug(url: str, method: str) -> tuple[str, str]:
    """Derive a human-friendly default command name and action slug from a URL."""
    cleaned_url = re.sub(r"\{\{.*?\}\}|\{%.*?%\}", "param", url)
    parsed = urlsplit(cleaned_url)
    segments = [
        seg
        for seg in (parsed.path or "").split("/")
        if seg and seg.lower() not in {"api", "v1", "v2", "v3", "rest"}
    ]
    host_part = (parsed.hostname or "").split(".")[0]

    words: list[str] = []
    if segments:
        tail = segments[-2:] if len(segments) >= 2 else segments[-1:]
        for piece in tail:
            words.extend(part for part in re.split(r"[^A-Za-z0-9]+", piece) if part)
    if not words and host_part:
        words.append(host_part)
    if not words:
        words = [method.lower(), "command"]

    friendly = " ".join(w.capitalize() for w in words[:4]).strip()
    derived_slug = slugify(friendly) or slugify(f"{method}_command") or "rest_command"
    return friendly, derived_slug


def _clamp_timeout(raw_val: str) -> int:
    """Parse `-m` / `--max-time` seconds and clamp to `[MIN_TIMEOUT, MAX_TIMEOUT]`."""
    try:
        numeric = float(raw_val)
    except (TypeError, ValueError) as err:
        raise CurlParseError(f"Invalid max-time value: {raw_val!r}") from err
    if not math.isfinite(numeric) or numeric <= 0:
        raise CurlParseError(f"max-time must be positive: {raw_val!r}")
    rounded = max(1, int(math.ceil(numeric)))
    return max(MIN_TIMEOUT, min(MAX_TIMEOUT, rounded))


def _reassemble_unquoted_jinja_tokens(tokens: list[str]) -> list[str]:
    """Re-join tokens split across spaces inside unquoted `{{ ... }}` or `{% ... %}` blocks."""
    merged: list[str] = []
    idx = 0
    while idx < len(tokens):
        current = tokens[idx]
        while idx + 1 < len(tokens) and (
            current.count("{{") > current.count("}}")
            or current.count("{%") > current.count("%}")
        ):
            idx += 1
            current = f"{current} {tokens[idx]}"
        merged.append(current)
        idx += 1
    return merged


def parse_curl(raw_str: str) -> dict[str, Any]:
    """Parse a raw cURL CLI string into a pre-populated RESTless command dictionary."""
    if not isinstance(raw_str, str) or not raw_str.strip():
        raise CurlParseError("cURL command cannot be empty.")

    collapsed = _strip_line_continuations(raw_str)
    # Strip optional leading shell prompt (`$ curl ...` or `> curl ...`)
    collapsed = re.sub(r"^\s*[$>]\s+", "", collapsed)

    try:
        tokens = _reassemble_unquoted_jinja_tokens(
            shlex.split(collapsed, posix=True)
        )
    except ValueError as err:
        raise CurlParseError(f"Malformed quoting in cURL command: {err}") from err

    if not tokens:
        raise CurlParseError("cURL command cannot be empty.")

    first = tokens[0].lower()
    if first in {"curl", "curl.exe"}:
        tokens = tokens[1:]
    else:
        raise CurlParseError("Command must begin with 'curl'.")

    if not tokens:
        raise CurlParseError("cURL command is missing arguments and URL.")

    explicit_method: str | None = None
    is_get_flag = False
    is_head_flag = False
    url: str | None = None
    verify_ssl: bool = DEFAULT_VERIFY_SSL
    timeout: int = DEFAULT_TIMEOUT

    auth_type: str = AUTH_NONE
    auth_username = ""
    auth_password = ""
    auth_token = ""
    auth_header_name = DEFAULT_AUTH_HEADER_NAME

    headers: dict[str, str] = {}
    explicit_content_type: str | None = None
    data_chunks: list[str] = []
    saw_urlencode = False

    def _consume_value(idx: int, flag: str) -> tuple[str, int]:
        if idx + 1 >= len(tokens):
            raise CurlParseError(f"Missing argument for flag '{flag}'.")
        return tokens[idx + 1], idx + 2

    def _process_header(raw_header: str) -> None:
        nonlocal auth_type, auth_username, auth_password, auth_token, explicit_content_type
        if ":" not in raw_header:
            return
        h_name, h_val = raw_header.split(":", 1)
        key = h_name.strip()
        val = h_val.strip()
        if not key:
            return
        lower_key = key.lower()
        if lower_key == "authorization":
            if val.lower().startswith("bearer "):
                token_candidate = val[7:].strip()
                if token_candidate:
                    auth_type = AUTH_BEARER
                    auth_token = token_candidate
                    return
            elif val.lower().startswith("basic "):
                b64_candidate = val[6:].strip()
                try:
                    decoded = base64.b64decode(b64_candidate, validate=True).decode("utf-8")
                    if ":" in decoded:
                        u_part, p_part = decoded.split(":", 1)
                        auth_type = AUTH_BASIC
                        auth_username = u_part
                        auth_password = p_part
                        return
                except (binascii.Error, UnicodeDecodeError):
                    pass
        if lower_key == "content-type":
            if val:
                explicit_content_type = val
            return
        headers[key] = val

    def _process_user(raw_user: str) -> None:
        nonlocal auth_type, auth_username, auth_password
        auth_type = AUTH_BASIC
        if ":" in raw_user:
            auth_username, auth_password = raw_user.split(":", 1)
        else:
            auth_username = raw_user
            auth_password = ""

    def _process_data(raw_data: str, *, urlencoded: bool = False) -> None:
        nonlocal saw_urlencode
        if urlencoded:
            saw_urlencode = True
            if "=" in raw_data and not raw_data.startswith("="):
                k_part, v_part = raw_data.split("=", 1)
                data_chunks.append(urlencode([(k_part, v_part)]))
            else:
                data_chunks.append(urlencode([("", raw_data)]).lstrip("="))
        else:
            data_chunks.append(raw_data)

    idx = 0
    while idx < len(tokens):
        tok = tokens[idx]
        if not tok or tok == "\n":
            idx += 1
            continue

        if tok in {"-X", "--request"}:
            val, idx = _consume_value(idx, tok)
            explicit_method = val.strip().upper()
            continue
        if tok.startswith("--request="):
            explicit_method = tok.split("=", 1)[1].strip().upper()
            idx += 1
            continue
        if tok.startswith("-X") and len(tok) > 2:
            explicit_method = tok[2:].strip().upper()
            idx += 1
            continue

        if tok in {"-H", "--header"}:
            val, idx = _consume_value(idx, tok)
            _process_header(val)
            continue
        if tok.startswith("--header="):
            _process_header(tok.split("=", 1)[1])
            idx += 1
            continue
        if tok.startswith("-H") and len(tok) > 2:
            _process_header(tok[2:])
            idx += 1
            continue

        if tok in {"-u", "--user"}:
            val, idx = _consume_value(idx, tok)
            _process_user(val)
            continue
        if tok.startswith("--user="):
            _process_user(tok.split("=", 1)[1])
            idx += 1
            continue
        if tok.startswith("-u") and len(tok) > 2:
            _process_user(tok[2:])
            idx += 1
            continue

        if tok in {"-d", "--data", "--data-raw", "--data-binary", "--data-ascii"}:
            val, idx = _consume_value(idx, tok)
            _process_data(val, urlencoded=False)
            continue
        if any(
            tok.startswith(prefix)
            for prefix in ("--data=", "--data-raw=", "--data-binary=", "--data-ascii=")
        ):
            _process_data(tok.split("=", 1)[1], urlencoded=False)
            idx += 1
            continue
        if tok.startswith("-d") and len(tok) > 2:
            _process_data(tok[2:], urlencoded=False)
            idx += 1
            continue

        if tok == "--data-urlencode":
            val, idx = _consume_value(idx, tok)
            _process_data(val, urlencoded=True)
            continue
        if tok.startswith("--data-urlencode="):
            _process_data(tok.split("=", 1)[1], urlencoded=True)
            idx += 1
            continue

        if tok in {"-k", "--insecure"}:
            verify_ssl = False
            idx += 1
            continue

        if tok in {"-G", "--get"}:
            is_get_flag = True
            idx += 1
            continue

        if tok in {"-I", "--head"}:
            is_head_flag = True
            idx += 1
            continue

        if tok in {"-m", "--max-time", "--connect-timeout"}:
            val, idx = _consume_value(idx, tok)
            timeout = _clamp_timeout(val)
            continue
        if tok.startswith("--max-time=") or tok.startswith("--connect-timeout="):
            timeout = _clamp_timeout(tok.split("=", 1)[1])
            idx += 1
            continue
        if tok.startswith("-m") and len(tok) > 2:
            timeout = _clamp_timeout(tok[2:])
            idx += 1
            continue

        if tok == "--url":
            val, idx = _consume_value(idx, tok)
            url = val.strip()
            continue
        if tok.startswith("--url="):
            url = tok.split("=", 1)[1].strip()
            idx += 1
            continue

        # Ignore common benign cURL CLI flags that take a single value
        if tok in {"-o", "--output", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "-c", "--cookie-jar"}:
            _, idx = _consume_value(idx, tok)
            continue

        # Ignore common benign boolean flags (`-s`, `-S`, `-L`, `-v`, `-i`, `--compressed`, `-sSL`, etc.)
        if tok.startswith("--"):
            idx += 1
            continue
        if tok.startswith("-") and len(tok) > 1:
            if "k" in tok[1:]:
                verify_ssl = False
            if "G" in tok[1:]:
                is_get_flag = True
            if "I" in tok[1:]:
                is_head_flag = True
            idx += 1
            continue

        if url is None:
            url = tok.strip()
        idx += 1

    if not url:
        raise CurlParseError("No target URL found in cURL command.")

    has_template = "{{" in url or "{%" in url
    if not has_template and not (url.startswith("http://") or url.startswith("https://")):
        raise CurlParseError(f"URL must start with http:// or https:// (got {url!r}).")

    payload = "&".join(data_chunks) if len(data_chunks) > 1 else (data_chunks[0] if data_chunks else "")

    if explicit_method:
        method = explicit_method
    elif is_get_flag:
        method = "GET"
    elif data_chunks:
        method = "POST"
    elif is_head_flag:
        method = "HEAD"
    else:
        method = "GET"

    if method not in HTTP_METHODS:
        raise CurlParseError(f"Unsupported HTTP method '{method}'. Supported: {', '.join(HTTP_METHODS)}.")

    if is_get_flag and payload:
        parts = urlsplit(url)
        combined_query = f"{parts.query}&{payload}".strip("&") if parts.query else payload
        # Validate or keep raw query string if templated
        if "{{" not in combined_query and "{%" not in combined_query:
            _ = parse_qsl(combined_query, keep_blank_values=True)
        url = urlunsplit((parts.scheme, parts.netloc, parts.path, combined_query, parts.fragment))
        payload = ""

    if explicit_content_type:
        content_type = explicit_content_type
    elif saw_urlencode:
        content_type = "application/x-www-form-urlencoded"
    else:
        content_type = DEFAULT_CONTENT_TYPE

    name, derived_slug = _infer_name_and_slug(url, method)

    return {
        CONF_NAME: name,
        CONF_SLUG: derived_slug,
        CONF_ENABLED: DEFAULT_ENABLED,
        CONF_METHOD: method,
        CONF_URL: url,
        CONF_AUTH_TYPE: auth_type,
        CONF_AUTH_USERNAME: auth_username,
        CONF_AUTH_PASSWORD: auth_password,
        CONF_AUTH_TOKEN: auth_token,
        CONF_AUTH_HEADER_NAME: auth_header_name,
        CONF_HEADERS: headers,
        CONF_CONTENT_TYPE: content_type,
        CONF_PAYLOAD: payload,
        CONF_VERIFY_SSL: verify_ssl,
        CONF_TIMEOUT: timeout,
        CONF_CREATE_BUTTON: DEFAULT_CREATE_BUTTON,
    }
