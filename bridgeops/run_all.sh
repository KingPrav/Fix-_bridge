#!/usr/bin/env bash
# Run every BridgeOps case and compare each verdict with the expected one.
# Usage: NANDATOWN=/path/to/nandatown ./run_all.sh [out_dir]
set -u
cd "$(dirname "$0")"
NT="${NANDATOWN:-nandatown}"
OUT="${1:-/tmp/bridgeops-lab}"
declare -a CASES=("clean:PASSED" "duplicate:PASSED" "late:PASSED" "forged:PASSED" "forged_weak_auth:PASSED" "trusting_desk:FAILED" "traffic:PASSED" "holiday:PASSED" "incident:PASSED" "live:PASSED")
bad=0
for c in "${CASES[@]}"; do
  name="${c%%:*}"; want="${c##*:}"
  res=$("$NT" run "scenario_${name}.yaml" --out "$OUT" 2>&1)
  got=$(echo "$res" | sed -n 's/^Verdict: *//p')
  bundle=$(echo "$res" | sed -n 's/^Evidence bundle: //p')
  if [ "$got" = "$want" ]; then mark="as expected"; else mark="UNEXPECTED (wanted $want)"; bad=1; fi
  printf "%-18s %-8s %-26s %s\n" "$name" "$got" "$mark" "$bundle"
done
exit $bad
