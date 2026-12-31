#!/usr/bin/env bash
set -euo pipefail
if systemctl list-unit-files | grep -q videogallery.service; then
  sudo systemctl stop videogallery
  echo "VideoGallery service stopped."
else
  pkill -f "/opt/videogallery/dist/server.cjs" || pkill -f "dist/server.cjs" || true
fi
