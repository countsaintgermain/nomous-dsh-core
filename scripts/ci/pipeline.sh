#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

usage() {
  cat <<'EOF'
Usage: scripts/ci/pipeline.sh <command> [options]

Commands:
  detect      Detect the newest upstream DSH tag above the manifest baseline
  prepare     Create merge/upstream-v<version> and the conflict map
  classify    Classify merge risk
  gate        Run the deterministic revalidation gate
  review      Run the DSH agent reviewer (stage 3, after N-014)
  resolve     Run the DSH conflict resolver (stage 3, after N-014)
  finalize    Report the local evidence manifest

Common options: --root, --base, --tag, --product-root, --dry-run.
EOF
}

command="${1:-}"
shift || true
case "$command" in
  detect)
    exec node "$ROOT/scripts/ci/detect-tag.mjs" "$@"
    ;;
  prepare)
    exec node "$ROOT/scripts/ci/prepare-merge.mjs" "$@"
    ;;
  classify)
    exec node "$ROOT/scripts/ci/classify-cli.mjs" "$@"
    ;;
  gate)
    exec bash "$ROOT/scripts/ci/gate.sh" "$@"
    ;;
  review)
    if [ ! -f "$ROOT/scripts/ci/agent-review.mjs" ]; then
      echo "stage 3 (agent review) requires N-014; not enabled" >&2
      exit 2
    fi
    exec node "$ROOT/scripts/ci/agent-review.mjs" "$@"
    ;;
  resolve)
    if [ ! -f "$ROOT/scripts/ci/agent-resolve.mjs" ]; then
      echo "stage 3 (agent resolve) requires N-014; not enabled" >&2
      exit 2
    fi
    exec node "$ROOT/scripts/ci/agent-resolve.mjs" "$@"
    ;;
  finalize)
    exec node "$ROOT/scripts/ci/finalize.mjs" "$@"
    ;;
  --help|-h|help)
    usage
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac
