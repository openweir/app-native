#!/usr/bin/env bash
# Qualifies the Go kernel against every protocol the peer serves. See docs/qualify.md.
set -euo pipefail
usage="usage: core/qualify/run.sh [-quick] [-protocols a,b] [-update-baseline VERSION]"
cd "$(dirname "$0")/.."
quick='' protocols='' version=''
while (($#)); do
  case $1 in
    -quick) quick=-quick ;;
    -protocols) protocols=${2:?$usage}; shift ;;
    -update-baseline) version=${2:?$usage}; shift ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
  shift
done
work=$(mktemp -d)
trap 'exec 3>&-; wait; rm -rf "$work"' EXIT
go build -o "$work/qualify" ./cmd/qualify
go test -c -tags with_gvisor -o "$work/engine.test" ./internal/engine
mkfifo "$work/hold"
"$work/qualify" peer -dir "$work/peer" ${protocols:+-protocols "$protocols"} <"$work/hold" >"$work/peer.log" 2>&1 &
exec 3>"$work/hold"
until grep -q READY "$work/peer.log"; do
  kill -0 $! 2>/dev/null || { cat "$work/peer.log" >&2; exit 1; }
  sleep 0.2
done
(cd internal/engine && QUALIFY_PEER_DIR="$work/peer" QUALIFY_BIN="$work/qualify" QUALIFY_OUT="$work/results.jsonl" \
  QUALIFY_PROTOCOLS="$protocols" QUALIFY_FLAGS="$quick" \
  "$work/engine.test" -test.run '^(TestQualifyGoKernel|TestQualifyTUN)$' -test.timeout 3h >"$work/kernel.log" 2>&1) ||
  { tail -50 "$work/kernel.log" >&2; exit 1; }
cp "$work/results.jsonl" qualify/results.jsonl
if [[ -n $quick ]]; then
  "$work/qualify" check -budgets qualify/budgets-ci.json -baseline "$work/none.json" "$work/results.jsonl"
else
  "$work/qualify" check -budgets qualify/budgets.json -baseline qualify/baseline.json \
    ${version:+-update-baseline -version "$version"} "$work/results.jsonl"
fi
