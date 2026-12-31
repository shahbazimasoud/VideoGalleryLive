#!/usr/bin/env bash
set -euo pipefail
if systemctl list-unit-files | grep -q videogallery.service; then
  sudo systemctl restart videogallery
  echo "VideoGallery service restarted."
else
  bash "$(dirname "$0")/stop.sh"
  bash "$(dirname "$0")/start.sh"
fi
