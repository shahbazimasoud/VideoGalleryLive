#!/usr/bin/env bash
set -euo pipefail
if systemctl list-unit-files | grep -q videogallery.service; then
  sudo systemctl start videogallery
  echo "VideoGallery service started."
else
  npm run start
fi
