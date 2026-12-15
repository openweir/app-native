#!/bin/bash
# The Go licence gate for one build of the core: go-licenses check <package> under the current GOOS, GOARCH,
# CGO_ENABLED and GOFLAGS, run from core/. Forbidden and unknown licences fail. Modules go-licenses cannot
# classify are listed in core/go-licenses-notices.txt and checked here instead: the named file must still
# state the listed licence. go-licenses' --ignore matches path prefixes, so a listed module is skipped by
# "<module>/" (its own packages), and by "<module>" only when its root package is built; no module outside
# the list may then start with such a path.
set -euo pipefail
package=$1
go_licenses=${GO_LICENSES:-go-licenses}
ignore=(--ignore github.com/openweir/app-native/core/ --ignore github.com/openweir/subconv)
listed=" "
bare=()
failed=0
fail() { echo "::error::$1"; failed=1; }

# "<import path> <module path>" for every package the build compiles.
deps=$(go list -deps -f '{{.ImportPath}} {{with .Module}}{{.Path}}{{end}}' "$package" | tr -d '\r')

while read -r module file licence; do
  [[ -z ${module:-} || $module == \#* ]] && continue
  listed+="$module "
  ignore+=(--ignore "$module/")
  if grep -qxF "$module $module" <<< "$deps"; then ignore+=(--ignore "$module"); bare+=("$module"); fi
  # A module only some builds use may not be downloaded yet, and go list -m names no folder for it until it is.
  if ! go mod download "$module" 2>/dev/null; then
    fail "core/go-licenses-notices.txt lists $module, which go.mod no longer requires"; continue
  fi
  dir=$(go list -m -f '{{.Dir}}' "$module" | tr -d '\r')
  if [[ ! -f $dir/$file ]]; then fail "$module has no $file"; continue; fi
  text=$(tr -s ' \t\r\n' ' ' < "$dir/$file")
  case $licence in
    GPL-3.0-or-later) phrase="either version 3 of the License, or (at your option) any later version" ;;
    MIT) phrase="Permission is hereby granted, free of charge" ;;
    *) fail "$module: the gate has no check for $licence"; continue ;;
  esac
  [[ $text == *"$phrase"* ]] || fail "$module's $file no longer states $licence"
done < <(tr -d '\r' < go-licenses-notices.txt) # a Windows checkout may end its lines with CRLF

while read -r module; do
  [[ $listed == *" $module "* ]] && continue
  for entry in ${bare[@]+"${bare[@]}"}; do
    if [[ $module == "$entry"* ]]; then
      fail "$module starts with the listed $entry, so go-licenses would skip it: check its licence and list it"
    fi
  done
done < <(awk 'NF > 1 { print $2 }' <<< "$deps" | sort -u)

"$go_licenses" check "$package" "${ignore[@]}" --disallowed_types forbidden,unknown || failed=1
exit "$failed"
