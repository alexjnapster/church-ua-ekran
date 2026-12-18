#!/bin/bash
# Real-TV check for Church UA Екран, run from a computer with adb to the TV (Chromecast with Google TV):
#   bash tools/tv-perf.sh <adb-serial> [seconds]
# Cold start (am start -W), memory, and 2 minutes of the hall: slow-frame share and frame-time percentiles.
# Fails (exit 1) when the hall drops more than 5% frames or the cold start passes 2 s.
# Never wakes a sleeping TV and never runs while something else plays: check the remote is idle first.
set -e
D=${1:?adb serial}; SECS=${2:-120}; P=ua.church.kiosk
A() { adb -s "$D" shell "$@"; }
if A dumpsys power | grep -q "mWakefulness=Asleep"; then echo "tv-perf: TV is asleep, not waking it"; exit 2; fi
A am force-stop $P; sleep 2
T=$(A am start -W -n $P/.MainActivity | awk -F': ' '/TotalTime/{print $2}' | tr -d '\r')
sleep 8; A dumpsys gfxinfo $P reset >/dev/null; sleep "$SECS"
G=$(A dumpsys gfxinfo $P)
J=$(echo "$G" | awk '/Janky frames:/{gsub(/[()%]/,"",$4); print $4; exit}')
P50=$(echo "$G" | awk '/50th percentile/{print $3; exit}'); P90=$(echo "$G" | awk '/90th percentile/{print $3; exit}'); P99=$(echo "$G" | awk '/99th percentile/{print $3; exit}')
M=$(A dumpsys meminfo $P | awk '/TOTAL PSS:/{print int($3/1024); exit} /TOTAL:/{print int($2/1024); exit}')
echo "tv-perf: cold start ${T} ms, memory ${M} MB, slow frames ${J}%, p50 ${P50} p90 ${P90} p99 ${P99}"
awk -v j="${J:-100}" -v t="${T:-99999}" 'BEGIN{ exit (j > 5 || t > 2000) ? 1 : 0 }'
