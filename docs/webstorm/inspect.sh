#!/bin/sh
# Use a fresh result directory so resolved findings cannot persist from an earlier build.
set -eu
cd "$(dirname "$0")/../.."
project="$(cd . && pwd)"
out=$(mktemp -d)
echo "WebStorm report in $out"
"${WEBSTORM_INSPECT:?Set WEBSTORM_INSPECT to the WebStorm bin/inspect.sh file}" "$project" "$PWD/.idea/inspectionProfiles/Playbook.xml" "$out" -v2 -d "$project/src"
test -s "$out/.descriptions.xml" || { echo "Inspection did not produce a report."; exit 2; }
fail=0
for id in DuplicatedCode JSUnusedGlobalSymbols; do
  grep -q "shortName=\"$id\"" "$out/.descriptions.xml" || { echo "Inspection unavailable: $id"; exit 2; }
  if test -f "$out/$id.xml" && grep -q '<problem>' "$out/$id.xml"; then
    echo "$id found new issues. Review $out/$id.xml"
    fail=1
  else
    echo "Clear  $id"
  fi
done
exit "$fail"
