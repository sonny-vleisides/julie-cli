#!/usr/bin/env bash
# Julie CLI end-to-end test: sign in with `julie login` against a fake Julie box, then run a
# turn with `julie run` and check the minted install key reached every door.
#
#   1. builds the host `julie` binary (packages/cli/script/build.ts --single --skip-web-ui)
#   2. starts e2e/fake_julie.py on 127.0.0.1: OIDC discovery, /oauth/authorize auto-approve,
#      /oauth/token with PKCE S256 -> ak_<32 hex>, /v1/models, /v1/chat/completions, /mcp
#   3. writes ~/.config/julie/julie.jsonc with the installer keys pointing at the fake
#   4. runs `julie login --standalone` in a neutral directory, visits the printed authorize URL
#      (the fake redirects to the CLI's loopback callback) and waits for the sign-in to finish
#   5. runs `julie run --standalone --model julie/julie "Say hello"` and asserts the fake reply
#   6. asserts the fake saw the minted `Authorization: Bearer ak_...` on GET /v1/models,
#      POST /v1/chat/completions and POST /mcp
#
# Exits non-zero on any failure. Local iteration can skip the build with E2E_SKIP_BUILD=1.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

log() { printf '==> %s\n' "$*"; }
die() {
  printf 'e2e: %s\n' "$*" >&2
  exit 1
}

command -v bun >/dev/null 2>&1 || die "bun is required"
command -v python3 >/dev/null 2>&1 || die "python3 is required"
command -v curl >/dev/null 2>&1 || die "curl is required"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/julie-e2e.XXXXXX")"
PROJECT="$WORK/project"
HOME_DIR="$WORK/home"
FAKE_PID=""
LOGIN_PID=""

cleanup() {
  for pid in "$LOGIN_PID" "$FAKE_PID"; do
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  if [ "${KEEP_WORKDIR:-0}" = "1" ]; then
    printf 'e2e: kept workdir %s\n' "$WORK" >&2
  else
    rm -rf "$WORK"
  fi
}

on_exit() {
  rc=$?
  if [ "$rc" -ne 0 ]; then
    printf 'e2e: FAILED (exit %s); workdir %s\n' "$rc" "$WORK" >&2
    for file in login.log run.log fake.log curl.out; do
      if [ -s "$WORK/$file" ]; then
        printf -- '--- %s (tail) ---\n' "$file" >&2
        tail -n 40 "$WORK/$file" >&2 || true
      fi
    done
    if [ -s "$WORK/requests.jsonl" ]; then
      printf -- '--- requests.jsonl (tail) ---\n' >&2
      tail -n 40 "$WORK/requests.jsonl" >&2 || true
    fi
    KEEP_WORKDIR=1
  fi
  cleanup
  exit "$rc"
}
trap on_exit EXIT

mkdir -p "$PROJECT" "$HOME_DIR"

# --- 1. build the binary for the host ----------------------------------------------------------

if [ "${E2E_SKIP_BUILD:-0}" = "1" ]; then
  log "skipping build (E2E_SKIP_BUILD=1)"
else
  log "building the julie binary for the host"
  (cd "$ROOT/packages/cli" && bun run script/build.ts --single --skip-web-ui --skip-install)
fi

HOST_OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
HOST_ARCH="$(uname -m)"
case "$HOST_ARCH" in
  x86_64 | amd64) HOST_ARCH="x64" ;;
  arm64 | aarch64) HOST_ARCH="arm64" ;;
  *) die "unsupported host architecture: $HOST_ARCH" ;;
esac
BIN="${JULIE_E2E_BIN:-$ROOT/packages/cli/dist/cli-${HOST_OS}-${HOST_ARCH}/bin/julie}"
[ -x "$BIN" ] || die "julie binary not found or not executable: $BIN"
log "binary: $BIN"

# --- 2. start the fake Julie box ---------------------------------------------------------------

PORT_FILE="$WORK/port"
REQ_LOG="$WORK/requests.jsonl"
TOKEN_FILE="$WORK/token"
python3 "$ROOT/e2e/fake_julie.py" "$PORT_FILE" "$REQ_LOG" "$TOKEN_FILE" >"$WORK/fake.log" 2>&1 &
FAKE_PID=$!
for _ in $(seq 1 100); do
  [ -s "$PORT_FILE" ] && break
  kill -0 "$FAKE_PID" 2>/dev/null || die "fake Julie exited before listening"
  sleep 0.1
done
[ -s "$PORT_FILE" ] || die "fake Julie did not report a listening port"
PORT="$(tr -d '[:space:]' <"$PORT_FILE")"
BASE="http://127.0.0.1:$PORT"
log "fake Julie listening on $BASE"

# --- 3. write the installer config -------------------------------------------------------------

mkdir -p "$HOME_DIR/.config/julie"
cat >"$HOME_DIR/.config/julie/julie.jsonc" <<EOF
{
  // The keys the Julie installer writes; the rest comes from the baked defaults.
  "identities": {
    "julie": {
      "type": "oidc",
      "name": "Julie",
      "issuer": "$BASE",
      "client_id": "julie-cli",
      "scope": "openid"
    }
  },
  "providers": {
    "julie": {
      "settings": { "baseURL": "$BASE/v1" }
    }
  },
  "mcp": {
    "servers": {
      "julie": {
        "type": "remote",
        "url": "$BASE/mcp",
        "identity": "julie",
        "protocol": "legacy",
        "codemode": false
      }
    }
  }
}
EOF

JULIE_ENV=(
  env
  -u JULIE_API_KEY -u OPENCODE_API_KEY -u OPENCODE_DISABLE_MODELS_FETCH
  HOME="$HOME_DIR"
  XDG_CONFIG_HOME="$HOME_DIR/.config"
  XDG_DATA_HOME="$HOME_DIR/.local/share"
  XDG_CACHE_HOME="$HOME_DIR/.cache"
  XDG_STATE_HOME="$HOME_DIR/.local/state"
  NO_COLOR=1
)

TIMEOUT_PREFIX=()
if command -v timeout >/dev/null 2>&1; then
  TIMEOUT_PREFIX=(timeout 180)
fi

# --- 4. sign in --------------------------------------------------------------------------------

log "signing in: julie login --standalone"
(cd "$PROJECT" && exec "${JULIE_ENV[@]}" "${TIMEOUT_PREFIX[@]}" "$BIN" login --standalone) >"$WORK/login.log" 2>&1 &
LOGIN_PID=$!

authorize_url() {
  python3 - "$WORK/login.log" <<'PY' 2>/dev/null || true
import re
import sys
try:
    data = open(sys.argv[1], "rb").read().decode("utf-8", "replace")
except OSError:
    data = ""
match = re.search(r"http://127\.0\.0\.1:\d+/oauth/authorize\?[^\s\x1b]+", data)
print(match.group(0) if match else "", end="")
PY
}

URL=""
for _ in $(seq 1 600); do
  URL="$(authorize_url)"
  [ -n "$URL" ] && break
  kill -0 "$LOGIN_PID" 2>/dev/null || break
  sleep 0.1
done
if [ -z "$URL" ]; then
  wait "$LOGIN_PID" || true
  die "julie login did not print an authorize URL"
fi
log "visiting the authorize URL (auto-approve redirect to the CLI loopback callback)"
curl -fsS -L --max-time 30 -o "$WORK/curl.out" "$URL" || die "curling the authorize URL failed"

LOGIN_STATUS=0
for _ in $(seq 1 600); do
  kill -0 "$LOGIN_PID" 2>/dev/null || break
  sleep 0.1
done
if kill -0 "$LOGIN_PID" 2>/dev/null; then
  die "julie login did not finish after the callback"
fi
wait "$LOGIN_PID" || LOGIN_STATUS=$?
LOGIN_PID=""
[ "$LOGIN_STATUS" -eq 0 ] || die "julie login exited $LOGIN_STATUS"
grep -Fq "Connected to Julie" "$WORK/login.log" || die "julie login did not report Connected to Julie"
log "signed in"

# --- 5. run a turn -----------------------------------------------------------------------------

log 'running a turn: julie run --standalone --model julie/julie "Say hello"'
RUN_STATUS=0
(cd "$PROJECT" && exec "${JULIE_ENV[@]}" "${TIMEOUT_PREFIX[@]}" "$BIN" run --standalone --model julie/julie "Say hello") >"$WORK/run.log" 2>&1 || RUN_STATUS=$?
[ "$RUN_STATUS" -eq 0 ] || die "julie run exited $RUN_STATUS"
grep -Fq "Hello from fake Julie." "$WORK/run.log" || die "julie run did not print the fake Julie answer"
log "julie run printed the fake Julie answer"

# --- 6. check what the fake box saw ------------------------------------------------------------

python3 - "$REQ_LOG" "$TOKEN_FILE" <<'PY' || die "fake Julie did not see the expected authenticated requests"
import json
import sys

req_log, token_file = sys.argv[1], sys.argv[2]
try:
    token = open(token_file, encoding="utf-8").read().strip()
except OSError:
    print("fake Julie: no token was minted (/oauth/token was never called successfully)")
    sys.exit(1)

if not token.startswith("ak_") or len(token) < 20:
    print(f"fake Julie: unexpected token shape {token!r}")
    sys.exit(1)

entries = []
with open(req_log, encoding="utf-8") as handle:
    for line in handle:
        line = line.strip()
        if line:
            entries.append(json.loads(line))

bearer = f"Bearer {token}"
problems = []


def first(method, path, **extra):
    for entry in entries:
        if entry.get("method") == method and entry.get("path") == path:
            if all(entry.get(key) == value for key, value in extra.items()):
                return entry
    return None


# The sign-in went through the fake's OIDC endpoints, not a cached credential.
discovery = first("GET", "/.well-known/openid-configuration") or first(
    "GET", "/.well-known/oauth-authorization-server"
)
if not discovery or discovery.get("status") != 200:
    problems.append("no 200 OIDC discovery request")
authorize = first("GET", "/oauth/authorize")
if not authorize or authorize.get("status") != 302:
    problems.append(f"/oauth/authorize did not redirect (got {authorize and authorize.get('status')})")
token_request = first("POST", "/oauth/token")
if not token_request or token_request.get("status") != 200:
    problems.append(f"/oauth/token exchange failed (got {token_request and token_request.get('status')})")

# The minted Bearer token reached each door.
for method, path, statuses in (
    ("GET", "/v1/models", {200}),
    ("POST", "/v1/chat/completions", {200}),
    ("POST", "/mcp", {200, 202}),
):
    matches = [
        entry
        for entry in entries
        if entry.get("method") == method and entry.get("path") == path and entry.get("authorization") == bearer
    ]
    if not matches:
        seen = sorted(
            {
                str(entry.get("authorization"))
                for entry in entries
                if entry.get("method") == method and entry.get("path") == path
            }
        )
        problems.append(f"{method} {path} never carried {bearer!r} (saw {seen or 'no request'})")
    elif not any(entry.get("status") in statuses for entry in matches):
        problems.append(f"{method} {path} with the Bearer token did not succeed (statuses {[e.get('status') for e in matches]})")

rejected = [entry for entry in entries if entry.get("status") == 401]
if rejected:
    problems.append(f"fake Julie rejected {len(rejected)} request(s) with 401: {rejected}")

if problems:
    for problem in problems:
        print(f"fake Julie: {problem}")
    print("--- requests ---")
    for entry in entries:
        print(json.dumps(entry, sort_keys=True))
    sys.exit(1)

counts = {}
for entry in entries:
    key = f"{entry.get('method')} {entry.get('path')}"
    counts[key] = counts.get(key, 0) + 1
print(f"fake Julie saw the Bearer token on /v1/models, /v1/chat/completions and /mcp ({sum(counts.values())} requests)")
for key in sorted(counts):
    print(f"  {counts[key]:>2}  {key}")
PY

log "PASS: julie login + run against the fake Julie box"
