#!/bin/bash
# Everything that must pass before a release, at the same time (they use different
# cores): go vet, both Windows builds, the Go tests and the browser test.
#   tools/check.sh            all of it
#   UITEST_ONLY="name|name"   only those browser checks (see smoke.py)
# Prints how long each took and ends with OK or FAILED.
cd "$(dirname "$0")/.."
export PATH="$HOME/sdk/go/bin:$PATH"
L=dist/check; rm -rf "$L"; mkdir -p "$L"
t0=$(date +%s)
run() { # name, command…: in the background, its output in dist/check/<name>.log
  local n=$1; shift
  ( s=$(date +%s); "$@" > "$L/$n.log" 2>&1; echo "$? $(( $(date +%s) - s ))" > "$L/$n.status" ) &
}
# the packages by name, not ./...: the browser test deletes and remakes dist/sim* meanwhile, which ./... would walk
run vet go vet . ./tools/...
run win-web env GOOS=windows GOARCH=amd64 go build -o /dev/null .
run win-desktop env GOOS=windows GOARCH=amd64 go build -tags desktop -o /dev/null .
run gotest go test -count=1 . ./tools/...
run browser tools/uitest/run.sh
wait
fail=0
for n in vet win-web win-desktop gotest browser; do
  read -r code secs < "$L/$n.status"
  extra=""
  [ $n = gotest ] && extra=$(grep -E '^--- FAIL' "$L/$n.log" | sed 's/ (.*//' | tr '\n' ' ')
  [ $n = browser ] && extra=$(tail -1 "$L/$n.log")
  # two Go tests can fail on this Mac for local reasons (AGENTS.md): not a failure here
  if [ $n = gotest ] && [ "$code" != 0 ] && [ -z "$(grep -E '^--- FAIL' "$L/$n.log" | grep -vE 'TestLocalShell|TestPostgresQueryWindow')" ] && grep -q '^--- FAIL' "$L/$n.log"; then code=0; extra="$extra(known local)"; fi
  printf '%-12s %s  %3ss  %s\n' "$n" "$([ "$code" = 0 ] && echo ok || echo FAIL)" "$secs" "$extra"
  [ "$code" = 0 ] || fail=1
done
[ $fail = 0 ] && echo "OK in $(( $(date +%s) - t0 ))s" || { grep -h "✗" "$L/browser.log" 2>/dev/null; echo "FAILED (logs in $L)"; exit 1; }
