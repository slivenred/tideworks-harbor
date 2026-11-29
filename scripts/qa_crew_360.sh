#!/usr/bin/env bash
set -euo pipefail
# Captures a 4-angle (Front, 3/4, Side, Back) turnaround sheet of a crew character inside the real Three.js Control Room!
CREW_ID="${1:-vela}"
OUT_SHEET="${2:-/Users/sliven/.gemini/antigravity/brain/04bddfd4-b242-450d-a604-14b304bebbd8/scratch/qa/turnaround_${CREW_ID}.jpg}"
GLB_OVERRIDE="${3:-}"
TMP_DIR="/Users/sliven/.gemini/antigravity/brain/04bddfd4-b242-450d-a604-14b304bebbd8/scratch/qa/tmp_360_${CREW_ID}"
mkdir -p "$TMP_DIR"

agent-browser set viewport 1280 720 >/dev/null
agent-browser open "http://127.0.0.1:5178/" >/dev/null
agent-browser wait 2200 >/dev/null
agent-browser eval "window.__tideworks.setStage('crew'); window.__tideworks.setCrew('${CREW_ID}');" >/dev/null
agent-browser wait 1600 >/dev/null

if [ -n "$GLB_OVERRIDE" ]; then
  agent-browser eval "window.__tideworks.loadCrewGlbUrl('${GLB_OVERRIDE}')" >/dev/null
  agent-browser wait 1600 >/dev/null
fi

# Note: In Control Room, camera looks along +Z toward character; yaw = Math.PI faces camera directly!
# Front (Math.PI), 3/4 (Math.PI - 0.65), Side Profile (Math.PI - 1.5708), Back (0)
agent-browser eval "window.__tideworks.setCrewYaw(Math.PI, false)" >/dev/null
agent-browser wait 400 >/dev/null
agent-browser screenshot "$TMP_DIR/01_front.png" >/dev/null

agent-browser eval "window.__tideworks.setCrewYaw(Math.PI - 0.68, false)" >/dev/null
agent-browser wait 400 >/dev/null
agent-browser screenshot "$TMP_DIR/02_tq.png" >/dev/null

agent-browser eval "window.__tideworks.setCrewYaw(Math.PI - 1.5708, false)" >/dev/null
agent-browser wait 400 >/dev/null
agent-browser screenshot "$TMP_DIR/03_side.png" >/dev/null

agent-browser eval "window.__tideworks.setCrewYaw(0, false)" >/dev/null
agent-browser wait 400 >/dev/null
agent-browser screenshot "$TMP_DIR/04_back.png" >/dev/null

echo "ERRORS (${CREW_ID}):"
agent-browser errors
agent-browser close >/dev/null

# Crop around character region (left-center 760x720) for crisp 4-panel horizontal turnaround sheet!
ffmpeg -y \
  -i "$TMP_DIR/01_front.png" \
  -i "$TMP_DIR/02_tq.png" \
  -i "$TMP_DIR/03_side.png" \
  -i "$TMP_DIR/04_back.png" \
  -filter_complex "[0:v]crop=680:720:220:0,scale=420:445[a];[1:v]crop=680:720:220:0,scale=420:445[b];[2:v]crop=680:720:220:0,scale=420:445[c];[3:v]crop=680:720:220:0,scale=420:445[d];[a][b][c][d]hstack=inputs=4" \
  -q:v 3 "$OUT_SHEET" -loglevel error

echo "Saved 360 turnaround sheet: $OUT_SHEET"
