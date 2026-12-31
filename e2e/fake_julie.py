#!/usr/bin/env python3
"""Fake Julie box for the Julie CLI end-to-end test. 127.0.0.1 only.

Speaks the shapes the real Julie box serves (see LOGIN-SPEC.md):

  GET  /.well-known/openid-configuration      OIDC discovery
  GET  /.well-known/oauth-authorization-server RFC 8414 probe (same document)
  GET  /.well-known/jwks.json                 {"keys": []} (no ID tokens are signed)
  GET  /oauth/authorize                       validate the request, 400 on bad params,
                                              otherwise redirect to the loopback callback with code+state
  POST /oauth/token                           authorization_code + PKCE S256 -> ak_<32 hex>
  GET  /v1/models                             requires the minted Bearer token
  POST /v1/chat/completions                   requires the minted Bearer token; streams or returns a short reply
  POST /mcp                                   requires the minted Bearer token; minimal MCP JSON-RPC

Arguments: <port-file> <requests.jsonl> <token-file>
  - binds 127.0.0.1:0 and writes the chosen port to <port-file> (atomically)
  - appends one JSON line per request to <requests.jsonl>
  - writes the minted access token to <token-file> once /oauth/token succeeds
"""

import json
import os
import re
import secrets
import sys
import threading
import urllib.parse
from base64 import urlsafe_b64encode
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT_FILE = sys.argv[1] if len(sys.argv) > 1 else "port"
LOG_FILE = sys.argv[2] if len(sys.argv) > 2 else "requests.jsonl"
TOKEN_FILE = sys.argv[3] if len(sys.argv) > 3 else "token"

REPLY_TEXT = "Hello from fake Julie."

# Query params OpenCode's OIDC client requires (LOGIN-SPEC.md section 4).
PKCE_RE = re.compile(r"^[A-Za-z0-9_-]{43,128}$")

# Julie's models payload for an `openrouter` format discovery (gateway/discovery.ts).
MODELS = {
    "object": "list",
    "data": [
        {
            "id": "julie",
            "object": "model",
            "owned_by": "julie",
            "context_window": 262144,
            "max_context_window": 262144,
            "max_input_tokens": 200000,
            "max_output_tokens": 8192,
            "token_accounting": {"auto_compact_token_limit": 180000},
            "reasoning": {
                "supported_efforts": ["low", "medium", "high"],
                "default_effort": "medium",
                "default_enabled": True,
            },
        },
        {
            "id": "claude-sonnet-5-5",
            "object": "model",
            "owned_by": "julie",
            "max_input_tokens": 200000,
            "max_output_tokens": 64000,
        },
    ],
}

LOCK = threading.Lock()
STATE = {"codes": {}, "token": None}


def log(entry):
    line = json.dumps(entry, sort_keys=True)
    with LOCK:
        with open(LOG_FILE, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")
            handle.flush()


def write_atomic(path, text):
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(text)
    os.replace(tmp, path)


def pkce_s256(verifier):
    digest = sha256(verifier.encode("ascii")).digest()
    return urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def validate_authorize(query):
    """Returns (code_challenge, redirect_uri, state, scope) or an error string."""
    one = lambda name: query.get(name, [""])[0]
    if one("response_type") != "code":
        return "response_type must be code"
    if one("client_id") != "julie-cli":
        return "unknown client_id"
    redirect_uri = one("redirect_uri")
    try:
        parsed = urllib.parse.urlsplit(redirect_uri)
        port = parsed.port
    except ValueError:
        return "redirect_uri is not a valid URL"
    if (
        parsed.scheme != "http"
        or parsed.hostname not in ("127.0.0.1", "localhost")
        or port is None
        or not 1024 <= port <= 65535
        or parsed.path != "/callback"
        or parsed.query
        or parsed.fragment
        or parsed.username is not None
        or parsed.password is not None
    ):
        return "redirect_uri must be http://127.0.0.1:<port>/callback"
    state = one("state")
    if not state or len(state) > 512 or any(not 32 <= ord(ch) <= 126 for ch in state):
        return "state is missing or malformed"
    challenge = one("code_challenge")
    if not PKCE_RE.match(challenge):
        return "code_challenge is missing or malformed"
    if one("code_challenge_method") != "S256":
        return "code_challenge_method must be S256"
    return (challenge, redirect_uri, state, one("scope"))


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    # --- plumbing -----------------------------------------------------------

    def _read_body(self):
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            chunks = []
            while True:
                size_line = self.rfile.readline().strip()
                size = int(size_line.split(b";")[0] or b"0", 16)
                if size == 0:
                    self.rfile.readline()
                    break
                chunks.append(self.rfile.read(size))
                self.rfile.read(2)  # trailing CRLF
            return b"".join(chunks)
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def _send(self, code, body=b"", ctype="application/json", extra_headers=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if body:
            self.wfile.write(body)
        return code

    def _record(self, method, path, status, **extra):
        entry = {
            "method": method,
            "path": path,
            "authorization": self.headers.get("Authorization"),
            "status": status,
        }
        entry.update({k: v for k, v in extra.items() if v is not None})
        log(entry)

    def _bearer_ok(self):
        token = STATE["token"]
        return token is not None and self.headers.get("Authorization") == f"Bearer {token}"

    def _unauthorized(self, method, path):
        status = self._send(401, {"error": {"message": "invalid api key"}})
        self._record(method, path, status)

    def do_OPTIONS(self):
        status = self._send(204)
        self._record("OPTIONS", self.path, status)

    def do_DELETE(self):
        status = self._send(405, {"error": {"message": "method not allowed"}})
        self._record("DELETE", self.path, status)

    # --- GET ----------------------------------------------------------------

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        path = url.path

        if path in ("/.well-known/openid-configuration", "/.well-known/oauth-authorization-server"):
            base = f"http://127.0.0.1:{self.server.server_address[1]}"
            status = self._send(
                200,
                {
                    "issuer": base,
                    "authorization_endpoint": f"{base}/oauth/authorize",
                    "token_endpoint": f"{base}/oauth/token",
                    "jwks_uri": f"{base}/.well-known/jwks.json",
                    "response_types_supported": ["code"],
                    "grant_types_supported": ["authorization_code"],
                    "code_challenge_methods_supported": ["S256"],
                    "token_endpoint_auth_methods_supported": ["none"],
                    "scopes_supported": ["openid"],
                    "subject_types_supported": ["public"],
                    "id_token_signing_alg_values_supported": ["RS256"],
                    "claims_supported": ["sub"],
                },
            )
            self._record("GET", path, status)
            return

        if path == "/.well-known/jwks.json":
            status = self._send(200, {"keys": []})
            self._record("GET", path, status)
            return

        if path == "/oauth/authorize":
            query = urllib.parse.parse_qs(url.query, keep_blank_values=True)
            validated = validate_authorize(query)
            if isinstance(validated, str):
                status = self._send(
                    400,
                    f"<!doctype html><title>Unsupported sign-in request</title><p>{validated}</p>",
                    ctype="text/html; charset=utf-8",
                )
                self._record("GET", path, status, error=validated)
                return
            challenge, redirect_uri, state, scope = validated
            code = secrets.token_urlsafe(32)
            with LOCK:
                STATE["codes"][code] = {
                    "code_challenge": challenge,
                    "redirect_uri": redirect_uri,
                    "scope": scope,
                }
            location = f"{redirect_uri}?{urllib.parse.urlencode({'code': code, 'state': state}, quote_via=urllib.parse.quote)}"
            status = self._send(302, b"", ctype="text/plain", extra_headers={"Location": location})
            self._record("GET", path, status, redirect=location)
            return

        if path == "/v1/models":
            if not self._bearer_ok():
                self._unauthorized("GET", path)
                return
            status = self._send(200, MODELS)
            self._record("GET", path, status)
            return

        if path == "/mcp":
            if not self._bearer_ok():
                self._unauthorized("GET", path)
                return
            # No standalone SSE stream: the Streamable HTTP transport treats 405 as "use POST".
            status = self._send(405, {"error": {"message": "use POST"}})
            self._record("GET", path, status)
            return

        status = self._send(404, {"error": {"message": "not found"}})
        self._record("GET", path, status)

    # --- POST ---------------------------------------------------------------

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        raw = self._read_body()

        if path == "/oauth/token":
            form = urllib.parse.parse_qs(raw.decode("utf-8", "replace"), keep_blank_values=True)
            one = lambda name: form.get(name, [""])[0]
            error = None
            code = one("code")
            with LOCK:
                entry = STATE["codes"].pop(code, None) if code else None
            if one("grant_type") != "authorization_code":
                error = ("unsupported_grant_type", "only authorization_code is supported")
            elif one("client_id") != "julie-cli":
                error = ("invalid_client", "unknown client_id")
            elif entry is None:
                error = ("invalid_grant", "This sign-in is no longer valid. Run julie login again.")
            elif one("redirect_uri") != entry["redirect_uri"]:
                error = ("invalid_grant", "This sign-in is no longer valid. Run julie login again.")
            else:
                verifier = one("code_verifier")
                if not verifier or pkce_s256(verifier) != entry["code_challenge"]:
                    error = ("invalid_grant", "This sign-in is no longer valid. Run julie login again.")
            if error:
                status = self._send(400, {"error": error[0], "error_description": error[1]})
                self._record("POST", path, status, error=error[0])
                return
            token = "ak_" + secrets.token_hex(16)
            with LOCK:
                STATE["token"] = token
            write_atomic(TOKEN_FILE, token + "\n")
            status = self._send(
                200,
                {"access_token": token, "token_type": "Bearer", "scope": "llm mcp"},
                extra_headers={"Pragma": "no-cache"},
            )
            self._record("POST", path, status)
            return

        if path == "/v1/chat/completions":
            if not self._bearer_ok():
                self._unauthorized("POST", path)
                return
            try:
                body = json.loads(raw or b"{}")
            except Exception:
                body = {}
            model = body.get("model", "julie")
            if body.get("stream"):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Connection", "close")
                self.end_headers()
                chunks = [
                    {
                        "id": "chatcmpl-fake1",
                        "object": "chat.completion.chunk",
                        "created": 1700000000,
                        "model": model,
                        "choices": [
                            {
                                "index": 0,
                                "delta": {"role": "assistant", "content": REPLY_TEXT},
                                "finish_reason": None,
                            }
                        ],
                    },
                    {
                        "id": "chatcmpl-fake1",
                        "object": "chat.completion.chunk",
                        "created": 1700000000,
                        "model": model,
                        "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                    },
                    {
                        "id": "chatcmpl-fake1",
                        "object": "chat.completion.chunk",
                        "created": 1700000000,
                        "model": model,
                        "choices": [],
                        "usage": {"prompt_tokens": 11, "completion_tokens": 5, "total_tokens": 16},
                    },
                ]
                for chunk in chunks:
                    self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode("utf-8"))
                    self.wfile.flush()
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                self.close_connection = True
                self._record("POST", path, 200, model=model, stream=True)
                return
            status = self._send(
                200,
                {
                    "id": "chatcmpl-fake1",
                    "object": "chat.completion",
                    "created": 1700000000,
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": REPLY_TEXT},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 11, "completion_tokens": 5, "total_tokens": 16},
                },
            )
            self._record("POST", path, status, model=model, stream=False)
            return

        if path == "/mcp":
            if not self._bearer_ok():
                self._unauthorized("POST", path)
                return
            try:
                request = json.loads(raw or b"{}")
            except Exception:
                request = {}
            rid = request.get("id")
            method = request.get("method")
            if method == "initialize":
                protocol = (request.get("params") or {}).get("protocolVersion", "2025-03-26")
                status = self._send(
                    200,
                    {
                        "jsonrpc": "2.0",
                        "id": rid,
                        "result": {
                            "protocolVersion": protocol,
                            "capabilities": {"tools": {}},
                            "serverInfo": {"name": "fake-julie-mcp", "version": "0.1.0"},
                        },
                    },
                )
            elif method == "tools/list":
                status = self._send(
                    200,
                    {
                        "jsonrpc": "2.0",
                        "id": rid,
                        "result": {
                            "tools": [
                                {
                                    "name": "echo",
                                    "description": "Echo text",
                                    "inputSchema": {
                                        "type": "object",
                                        "properties": {"text": {"type": "string"}},
                                        "required": ["text"],
                                    },
                                }
                            ]
                        },
                    },
                )
            elif method == "tools/call":
                arguments = (request.get("params") or {}).get("arguments") or {}
                status = self._send(
                    200,
                    {
                        "jsonrpc": "2.0",
                        "id": rid,
                        "result": {"content": [{"type": "text", "text": "echo:" + str(arguments.get("text", ""))}]},
                    },
                )
            elif rid is None:
                status = self._send(202, b"", ctype="text/plain")
            else:
                status = self._send(200, {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": "method not found"}})
            self._record("POST", path, status, rpc_method=method if isinstance(method, str) else None)
            return

        status = self._send(404, {"error": {"message": "not found"}})
        self._record("POST", path, status)


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    write_atomic(PORT_FILE, f"{server.server_address[1]}\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
