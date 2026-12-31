#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# VideoGallery (BasePanel v1.0.0) Uninstaller
# Repository: https://github.com/shahbazimasoud/VideoGalleryLive.git
# ==============================================================================

SERVICE_NAME="videogallery"
INSTALL_DIR="${VIDEOGALLERY_DIR:-/opt/videogallery}"
PURGE_APP=false
PURGE_SSL=false

for arg in "$@"; do
  case "$arg" in
    --purge|--purge-app)
      PURGE_APP=true
      ;;
    --purge-ssl)
      PURGE_SSL=true
      ;;
    -h|--help)
      echo "Usage: sudo bash uninstall.sh [--purge-app] [--purge-ssl]"
      echo "Or:    curl -fsSL https://raw.githubusercontent.com/shahbazimasoud/VideoGalleryLive/main/uninstall.sh | sudo bash"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      exit 1
      ;;
  esac
done

if [ "${EUID:-}" != "0" ] && [ "$(id -u 2>/dev/null || true)" != "0" ]; then
  echo "Please run as root:"
  echo "  sudo bash uninstall.sh"
  echo "  Or: curl -fsSL https://raw.githubusercontent.com/shahbazimasoud/VideoGalleryLive/main/uninstall.sh | sudo bash"
  exit 1
fi

echo "==> Stopping and removing systemd service (${SERVICE_NAME})..."
systemctl disable --now "${SERVICE_NAME}" 2>/dev/null || true
rm -f "/etc/systemd/system/${SERVICE_NAME}.service"
systemctl daemon-reload 2>/dev/null || true

echo "==> Removing Nginx configuration..."
rm -f /etc/nginx/sites-enabled/videogallery.conf /etc/nginx/sites-available/videogallery.conf
if [ "$PURGE_SSL" = "true" ]; then
  rm -f /etc/nginx/ssl/videogallery.crt /etc/nginx/ssl/videogallery.key
fi
if command -v nginx >/dev/null 2>&1 && nginx -t >/dev/null 2>&1; then
  systemctl reload nginx >/dev/null 2>&1 || true
fi

if [ "$PURGE_APP" = "true" ]; then
  RESOLVED_DIR="$(realpath -m "${INSTALL_DIR}" 2>/dev/null || echo "")"
  if [ -n "$RESOLVED_DIR" ] && [ "$RESOLVED_DIR" != "/" ] && [ "$RESOLVED_DIR" != "/opt" ] && [ "$RESOLVED_DIR" != "/home" ] && [ "$RESOLVED_DIR" != "/root" ] && [ "$RESOLVED_DIR" != "/var" ]; then
    echo "==> Removing application directory (${RESOLVED_DIR})..."
    rm -rf "${RESOLVED_DIR}"
  else
    echo "[WARN] Refusing to remove unsafe INSTALL_DIR: '${INSTALL_DIR}'"
  fi
  echo "[OK] VideoGallery service, Nginx config, and application files removed. PostgreSQL database and external video storage path were kept."
else
  echo "[OK] VideoGallery service and Nginx configuration removed."
  echo "     Application files in ${INSTALL_DIR}, database, and uploaded videos were kept."
  echo "     To also remove application files: sudo bash uninstall.sh --purge-app"
fi

