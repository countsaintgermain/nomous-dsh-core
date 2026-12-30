#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
exec node "$ROOT/scripts/ci/gate-runner.mjs" typert-artifacts --root "$ROOT" "$@"
