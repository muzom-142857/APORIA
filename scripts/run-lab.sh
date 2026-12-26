#!/usr/bin/env bash
set -euo pipefail
export OUT="${OUT:-$(mktemp -d)}"
mkdir -p "$OUT"
echo "$OUT"
case "${1:-screen}" in
screen)
 for name in A B C D cap12 C-cap12 gateB gateC gateD one eight long reset fee1 fee2; do echo "$name 0 108 0"; done;;
matched)
 for n in 2 3 4; do for policy in A D D-cap12; do for i in {0..4}; do echo "$policy-matched$n $i 102 $((i*102))"; done;done;done;;
controls)
 for i in {0..20}; do echo "balanced $i 108 $((i*108))"; done
 echo "level 0 324 0";;
matrix)
 for i in {0..20}; do echo "matrix $i 108 $((i*108))"; done;;
validate)
 for n in 2 3 4; do
 count=5; if [ "$n" = 2 ];then count=50;fi
 for ((i=0;i<count;i++));do echo "${2:?supply final candidate}-final$n $i 100 $((i*100))";done
 done;;
esac | xargs -n4 -P "${JOBS:-7}" node scripts/lab.mjs
