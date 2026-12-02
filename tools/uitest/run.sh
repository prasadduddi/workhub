#!/bin/bash
# Runs the browser smoke test against fresh demos (made-up data only).
# Set up once with tools/uitest/setup.sh.
# The checks run in UITEST_SHARDS parts at the same time (default 4; split by how long each took last time), each against
# its own demo (own data, port and pretend Jira; the pretend SSH servers are shared).
# UITEST_SHARDS=1 runs them one after another as before; UITEST_ONLY runs a few (one part).
set -e
cd "$(dirname "$0")/../.."
PY=tools/uitest/.venv/bin/python
[ -x "$PY" ] || { echo "Run tools/uitest/setup.sh once first"; exit 2; }
N=${UITEST_SHARDS:-4}; [ -n "$UITEST_ONLY" ] && N=1
NOOPEN=$(mktemp -d); printf '#!/bin/sh\nexit 0\n' > "$NOOPEN/open"; chmod +x "$NOOPEN/open"  # no browser window
demo() { # k: demo k (1 = the usual one, with the pretend SSH servers)
  local k=$1 sim="$PWD/dist/sim" extra=()
  [ "$k" -gt 1 ] && { sim="$PWD/dist/sim-$k"; extra=(SIM="$sim" PORT=$((47949 + k)) JIRA_PORT=$((47989 + k)) LAB=0 PREBUILT="$PWD/dist/sim"); }
  env "${extra[@]}" PATH="$NOOPEN:$PATH" tools/demolab/run-demo.sh reset >/dev/null
  env "${extra[@]}" PATH="$NOOPEN:$PATH" tools/demolab/run-demo.sh >/dev/null
}
stopall() { for k in $(seq 2 "$N"); do SIM="$PWD/dist/sim-$k" tools/demolab/run-demo.sh stop >/dev/null; done; tools/demolab/run-demo.sh stop >/dev/null; }
trap stopall EXIT
demo 1                                  # builds QuietSignal once; the others copy it
for k in $(seq 2 "$N"); do demo "$k" & done; wait
URL=$(grep -o 'http://[^ ]*' dist/sim/workhub.log | head -1)
echo "UI smoke test on $URL$([ "$N" -gt 1 ] && echo " (+ $((N - 1)) more demo$([ "$N" -gt 2 ] && echo s), in $N parts at once)")"
status=0
if [ "$N" = 1 ]; then
  "$PY" -I tools/uitest/smoke.py "$URL" "$PWD/dist/sim" || status=$?
  exit $status
fi
rm -f dist/uitest-*.status dist/uitest-*.log dist/uitest-times-*.json  # nothing left from an earlier run
for k in $(seq 1 "$N"); do
  sim="$PWD/dist/sim"; [ "$k" -gt 1 ] && sim="$PWD/dist/sim-$k"
  url=$(grep -o 'http://[^ ]*' "$sim/workhub.log" | head -1)
  ( UITEST_SHARD="$k/$N" UITEST_JIRA=$((47989 + k)) UITEST_LAB="$PWD/dist/sim" UITEST_TIMES="$PWD/dist/uitest-times.json" UITEST_TIMES_OUT="$PWD/dist/uitest-times-$k.json" "$PY" -I tools/uitest/smoke.py "$url" "$sim" > "dist/uitest-$k.log" 2>&1; echo $? > "dist/uitest-$k.status" ) &
done
wait
pass=0; fail=0
for k in $(seq 1 "$N"); do
  grep -vE '^[0-9]+ passed, [0-9]+ failed' "dist/uitest-$k.log" || true
  read -r p _ f _ < <(grep -E '^[0-9]+ passed, [0-9]+ failed' "dist/uitest-$k.log" | tail -1 | tr ',' ' ') || true
  pass=$((pass + ${p:-0})); fail=$((fail + ${f:-0}))
  [ "$(cat "dist/uitest-$k.status" 2>/dev/null)" = 0 ] || status=1  # no status: that part didn't finish
done
[ "$fail" = 0 ] || status=1
# how long each check took (all parts, in order): the next run splits by these
"$PY" -c 'import json,sys; json.dump([x for f in sys.argv[1:] for x in json.load(open(f))], open("dist/uitest-times.json", "w"))' $(for k in $(seq 1 "$N"); do echo "dist/uitest-times-$k.json"; done) 2>/dev/null || true
echo
echo "$pass passed, $fail failed"
exit $status
