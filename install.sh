#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# VideoGallery (BasePanel v1.0.0) Interactive Enterprise Installer
# Repository: https://github.com/shahbazimasoud/VideoGalleryLive.git
# ==============================================================================

PANEL_VERSION="1.34.0"
REPO_URL="${VIDEOGALLERY_REPO_URL:-https://github.com/shahbazimasoud/VideoGalleryLive.git}"
SERVICE_NAME="videogallery"
DEFAULT_INSTALL_DIR="${VIDEOGALLERY_DIR:-/opt/videogallery}"

# Ensure full root PATH so dpkg/grub/service tools work cleanly under sudo/pipe
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

GREEN='\033[0;32m'
CYAN='\033[0;36m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

log_step()    { echo -e "\n${CYAN}${BOLD}==>${NC} ${BOLD}$1${NC}"; }
log_info()    { echo -e "${BLUE}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[OK]${NC} $1"; }
log_warning() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error()   { echo -e "${RED}[ERROR]${NC} $1"; }

# ------------------------------------------------------------------------------
# Strict Root Privilege Verification
# ------------------------------------------------------------------------------
is_root() {
  if [ "${EUID:-}" = "0" ]; then
    return 0
  fi
  local uid_val
  uid_val="$(id -u 2>/dev/null || true)"
  case "$uid_val" in
    0) return 0 ;;
    *) return 1 ;;
  esac
}

if ! is_root; then
  log_error "This installer must be run directly as root (UID 0)."
  echo -e "${YELLOW}Usage:${NC} sudo bash install.sh"
  echo -e "${YELLOW}Or:${NC}    curl -fsSL https://raw.githubusercontent.com/shahbazimasoud/VideoGalleryLive/main/install.sh | sudo bash"
  exit 1
fi

# ------------------------------------------------------------------------------
# Safe TTY Prompt Helper (Works for both local run & curl | sudo bash)
# ------------------------------------------------------------------------------
has_usable_tty() {
  (exec < /dev/tty) 2>/dev/null && (exec > /dev/tty) 2>/dev/null
}

prompt_read() {
  local prompt_msg="$1"
  local var_name="$2"
  local default_val="$3"
  local is_secret="${4:-false}"
  local user_input=""

  eval "local existing_val=\"\${$var_name:-}\""
  if [ -n "$existing_val" ]; then
    if [ "$is_secret" = "true" ]; then
      log_info "Using pre-configured value for ${var_name}: (hidden)"
    else
      log_info "Using pre-configured value for ${var_name}: ${existing_val}"
    fi
    return 0
  fi

  if has_usable_tty; then
    printf "%b" "$prompt_msg" > /dev/tty
    if [ "$is_secret" = "true" ]; then
      read -r -s user_input < /dev/tty || user_input=""
      echo "" > /dev/tty 2>/dev/null || true
    else
      read -r user_input < /dev/tty || user_input=""
    fi
  elif [ -t 0 ]; then
    printf "%b" "$prompt_msg"
    if [ "$is_secret" = "true" ]; then
      read -r -s user_input || user_input=""
      echo ""
    else
      read -r user_input || user_input=""
    fi
  else
    printf "%b" "$prompt_msg"
    user_input="$default_val"
    if [ "$is_secret" = "true" ]; then
      echo -e " ${YELLOW}[Default applied]${NC}"
    else
      echo -e " ${YELLOW}[Automated default: ${default_val}]${NC}"
    fi
  fi

  user_input=$(printf '%s' "$user_input" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  if [ -z "$user_input" ]; then
    printf -v "$var_name" '%s' "$default_val"
  else
    printf -v "$var_name" '%s' "$user_input"
  fi
}

# ------------------------------------------------------------------------------
# APT / DPKG Safety Guards (Prevents locks & unrelated kernel removal failures)
# ------------------------------------------------------------------------------
GRUB_POSTRM_ORIG="/etc/kernel/postrm.d/zz-update-grub"
GRUB_POSTRM_BACKUP="/root/.basepanel-zz-update-grub.bak"

restore_grub_postrm() {
  if [ -f "$GRUB_POSTRM_BACKUP" ] && [ ! -e "$GRUB_POSTRM_ORIG" ]; then
    mv -f "$GRUB_POSTRM_BACKUP" "$GRUB_POSTRM_ORIG" 2>/dev/null || true
    log_info "Restored ${GRUB_POSTRM_ORIG}."
  fi
}

cleanup_apt_timers() {
  restore_grub_postrm
  systemctl start apt-daily.timer 2>/dev/null || true
  systemctl start apt-daily-upgrade.timer 2>/dev/null || true
}
trap cleanup_apt_timers EXIT INT TERM

# Run apt/dpkg with a sanitized root environment (prevents polluted EUID/SUDO vars
# from causing "grub-mkconfig: You must run this as root" inside postrm hooks)
run_clean_root_apt() {
  env -i \
    HOME=/root \
    USER=root \
    LOGNAME=root \
    EUID=0 \
    PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    TERM="${TERM:-xterm}" \
    LANG="${LANG:-C.UTF-8}" \
    DEBIAN_FRONTEND=noninteractive \
    "$@"
}

wait_for_dpkg_lock() {
  local waited=0
  while fuser /var/lib/dpkg/lock /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock /var/cache/apt/archives/lock >/dev/null 2>&1; do
    if [ "$waited" -ge 60 ]; then
      log_warning "APT/DPKG lock is still held after 60s; attempting to continue..."
      break
    fi
    log_info "Waiting for another apt/dpkg process to finish... (${waited}s)"
    sleep 3
    waited=$((waited + 3))
  done
}

is_pkg_installed() {
  dpkg -s "$1" >/dev/null 2>&1 && dpkg -s "$1" 2>/dev/null | grep -q "Status: install ok installed"
}

safe_apt_update() {
  wait_for_dpkg_lock
  local retries=3
  local count=0
  until run_clean_root_apt apt-get update -y; do
    count=$((count + 1))
    if [ "$count" -ge "$retries" ]; then
      log_warning "apt-get update completed with warnings; continuing with existing package index."
      return 0
    fi
    log_warning "apt-get update busy or interrupted. Retrying (${count}/${retries})..."
    wait_for_dpkg_lock
    sleep 3
  done
}

safe_apt_install() {
  local missing=()
  for pkg in "$@"; do
    if ! is_pkg_installed "$pkg"; then
      missing+=("$pkg")
    fi
  done

  if [ "${#missing[@]}" -eq 0 ]; then
    log_info "Required packages already installed: $*"
    return 0
  fi

  wait_for_dpkg_lock
  local retries=2
  local count=0
  local apt_log="/tmp/basepanel_apt.log"
  local running_kernel
  running_kernel="$(uname -r 2>/dev/null || true)"
  local grub_bypass_attempted=false

  while true; do
    if run_clean_root_apt apt-get install -y \
      --no-install-recommends \
      -o Dpkg::Options::="--force-confdef" \
      -o Dpkg::Options::="--force-confold" \
      "${missing[@]}" 2>&1 | tee "$apt_log"; then
      rm -f "$apt_log"
      return 0
    fi

    # If a pre-existing NON-RUNNING kernel removal is stuck specifically on
    # zz-update-grub ("grub-mkconfig: You must run this as root"), temporarily
    # move zz-update-grub aside for this dpkg run, restore it immediately, and retry.
    if [ "$grub_bypass_attempted" = "false" ] \
      && grep -qE "zz-update-grub|grub-mkconfig: You must run this as root" "$apt_log" 2>/dev/null \
      && [ -f "$GRUB_POSTRM_ORIG" ] \
      && is_root; then
      if [ -n "$running_kernel" ] && grep -q "Removing linux-image-${running_kernel}" "$apt_log" 2>/dev/null; then
        log_error "Refusing to bypass grub postrm for the currently running kernel (${running_kernel})."
        rm -f "$apt_log"
        return 1
      fi

      grub_bypass_attempted=true
      log_warning "Detected a stuck non-running kernel removal failing on zz-update-grub/grub-mkconfig."
      log_warning "Temporarily bypassing ${GRUB_POSTRM_ORIG} to clear the queue and install BasePanel packages..."
      mv -f "$GRUB_POSTRM_ORIG" "$GRUB_POSTRM_BACKUP"

      run_clean_root_apt dpkg --configure -a >/dev/null 2>&1 || true
      if run_clean_root_apt apt-get install -y \
        --no-install-recommends \
        -o Dpkg::Options::="--force-confdef" \
        -o Dpkg::Options::="--force-confold" \
        "${missing[@]}" 2>&1 | tee "$apt_log"; then
        restore_grub_postrm
        log_info "Running update-grub best-effort after restoring postrm hook..."
        run_clean_root_apt update-grub >/dev/null 2>&1 || log_warning "update-grub reported a notice; BasePanel packages installed successfully."
        rm -f "$apt_log"
        return 0
      fi

      restore_grub_postrm
    fi

    count=$((count + 1))
    if [ "$count" -ge "$retries" ]; then
      log_error "apt-get install failed for: ${missing[*]}"
      rm -f "$apt_log"
      return 1
    fi
    log_warning "APT install failed (attempt ${count}/${retries}); retrying in 5s..."
    wait_for_dpkg_lock
    sleep 5
  done
}

# ------------------------------------------------------------------------------
# Detect Install Directory & Existing .env Defaults
# ------------------------------------------------------------------------------
SCRIPT_DIR="$(pwd)"
if [ -f "${SCRIPT_DIR}/package.json" ] && grep -qiE '"name"\s*:\s*"videogallery"' "${SCRIPT_DIR}/package.json"; then
  INSTALL_DIR="$SCRIPT_DIR"
else
  INSTALL_DIR="$DEFAULT_INSTALL_DIR"
fi

# Banner
echo -e "${CYAN}${BOLD}"
cat <<EOF
======================================================================
  __     ___     _             ____       _ _
  \ \   / (_) __| | ___  ___  / ___| __ _| | | ___ _ __ _   _
   \ \ / /| |/ _\` |/ _ \/ _ \| |  _ / _\` | | |/ _ \ '__| | | |
    \ V / | | (_| |  __/ (_) | |_| | (_| | | |  __/ |  | |_| |
     \_/  |_|\__,_|\___|\___/ \____|\__,_|_|_|\___|_|   \__, |
                                                        |___/

        Corporate Video Gallery Panel Installer (BasePanel)
        Version: ${PANEL_VERSION}
        Repository: ${REPO_URL}
======================================================================
EOF
echo -e "${NC}"

# Auto-detect Server IP
DETECTED_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
[ -z "$DETECTED_IP" ] && DETECTED_IP="127.0.0.1"

# Load existing values if upgrading and env var isn't already explicitly passed
if [ -f "${INSTALL_DIR}/.env" ]; then
  log_info "Existing configuration found at ${INSTALL_DIR}/.env (used as defaults)."
  read_env_val() {
    grep -E "^$1=" "${INSTALL_DIR}/.env" 2>/dev/null | head -n1 | cut -d'=' -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true
  }
  DEF_DOMAIN="$(read_env_val PANEL_DOMAIN)"
  DEF_USE_SSL="$(read_env_val USE_SSL)"
  DEF_SSL_PORT="$(read_env_val PANEL_SSL_PORT)"
  DEF_APP_PORT="$(read_env_val FRONTEND_PORT)"
  DEF_DB_NAME="$(read_env_val DB_NAME)"
  DEF_DB_USER="$(read_env_val DB_USER)"
  DEF_DB_PASS="$(read_env_val DB_PASSWORD)"
  DEF_DB_PORT="$(read_env_val DB_PORT)"
  DEF_ADMIN_USER="$(read_env_val ADMIN_USERNAME)"
  DEF_ADMIN_EMAIL="$(read_env_val ADMIN_EMAIL)"
  DEF_ADMIN_PASS="$(read_env_val ADMIN_INITIAL_PASSWORD)"
else
  DEF_DOMAIN=""
  DEF_USE_SSL=""
  DEF_SSL_PORT=""
  DEF_APP_PORT=""
  DEF_DB_NAME=""
  DEF_DB_USER=""
  DEF_DB_PASS=""
  DEF_DB_PORT=""
  DEF_ADMIN_USER=""
  DEF_ADMIN_EMAIL=""
  DEF_ADMIN_PASS=""
fi

# ------------------------------------------------------------------------------
# STEP 1: Network & Port Configuration
# ------------------------------------------------------------------------------
echo -e "\n${CYAN}${BOLD}╔══════════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}${BOLD}║         🌐  STEP 1: NETWORK, PORT & HTTPS CONFIGURATION              ║${NC}"
echo -e "${CYAN}${BOLD}╚══════════════════════════════════════════════════════════════════════╝${NC}\n"

prompt_read "${BOLD}Enter Server IP or Domain Name [Default: ${DEF_DOMAIN:-$DETECTED_IP}]: ${NC}" PANEL_DOMAIN "${DEF_DOMAIN:-$DETECTED_IP}"
prompt_read "${BOLD}Enable Nginx Reverse Proxy with HTTPS/SSL? (y/n) [Default: ${DEF_USE_SSL:-y}]: ${NC}" USE_SSL_INPUT "${DEF_USE_SSL:-y}"
case "$(printf '%s' "$USE_SSL_INPUT" | tr '[:upper:]' '[:lower:]')" in
  n|no|false|0) USE_SSL="false" ;;
  *)            USE_SSL="true" ;;
esac

if [ "$USE_SSL" = "true" ]; then
  while true; do
    prompt_read "${BOLD}Enter Public HTTPS / SSL Port [Default: ${DEF_SSL_PORT:-8444}]: ${NC}" PANEL_SSL_PORT "${DEF_SSL_PORT:-8444}"
    if [[ "$PANEL_SSL_PORT" =~ ^[0-9]+$ ]] && [ "$PANEL_SSL_PORT" -ge 1 ] && [ "$PANEL_SSL_PORT" -le 65535 ]; then
      break
    fi
    log_error "Invalid port number (must be 1-65535)."
    PANEL_SSL_PORT=""
  done
  INTERNAL_NODE_PORT="${APP_PORT:-3100}"
  if [ "$PANEL_SSL_PORT" -eq "$INTERNAL_NODE_PORT" ]; then
    INTERNAL_NODE_PORT="13100"
  fi
  PUBLIC_PORT="$PANEL_SSL_PORT"
  PUBLIC_SCHEME="https"
else
  while true; do
    prompt_read "${BOLD}Enter Panel HTTP Port [Default: ${DEF_APP_PORT:-3100}]: ${NC}" PANEL_HTTP_PORT "${DEF_APP_PORT:-3100}"
    if [[ "$PANEL_HTTP_PORT" =~ ^[0-9]+$ ]] && [ "$PANEL_HTTP_PORT" -ge 1 ] && [ "$PANEL_HTTP_PORT" -le 65535 ]; then
      break
    fi
    log_error "Invalid port number (must be 1-65535)."
    PANEL_HTTP_PORT=""
  done
  PANEL_SSL_PORT="$PANEL_HTTP_PORT"
  INTERNAL_NODE_PORT="$PANEL_HTTP_PORT"
  PUBLIC_PORT="$PANEL_HTTP_PORT"
  PUBLIC_SCHEME="http"
fi

# ------------------------------------------------------------------------------
# STEP 2: PostgreSQL Database Configuration
# ------------------------------------------------------------------------------
echo -e "\n${PURPLE}${BOLD}╔══════════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${PURPLE}${BOLD}║         🐘  STEP 2: POSTGRESQL DATABASE CONFIGURATION                ║${NC}"
echo -e "${PURPLE}${BOLD}╚══════════════════════════════════════════════════════════════════════╝${NC}\n"

prompt_read "${BOLD}Enter PostgreSQL Database Name [Default: ${DEF_DB_NAME:-videogallery_db}]: ${NC}" DB_NAME "${DEF_DB_NAME:-videogallery_db}"
prompt_read "${BOLD}Enter PostgreSQL Database Username [Default: ${DEF_DB_USER:-videogallery_user}]: ${NC}" DB_USER "${DEF_DB_USER:-videogallery_user}"

if [ -n "$DEF_DB_PASS" ]; then
  prompt_read "${BOLD}Enter PostgreSQL Database Password [ENTER to keep existing]: ${NC}" DB_PASSWORD_INPUT "" "true"
  DB_PASSWORD="${DB_PASSWORD_INPUT:-$DEF_DB_PASS}"
else
  prompt_read "${BOLD}Enter PostgreSQL Database Password [ENTER to auto-generate]: ${NC}" DB_PASSWORD_INPUT "" "true"
  if [ -z "$DB_PASSWORD_INPUT" ]; then
    DB_PASSWORD=$(openssl rand -base64 18 2>/dev/null | tr -dc 'a-zA-Z0-9' | head -c 20 || echo "BpDbPass_$(date +%s)")
    log_success "Generated secure random database password."
  else
    DB_PASSWORD="$DB_PASSWORD_INPUT"
  fi
fi

while true; do
  prompt_read "${BOLD}Enter PostgreSQL Port [Default: ${DEF_DB_PORT:-5432}]: ${NC}" DB_PORT "${DEF_DB_PORT:-5432}"
  if [[ "$DB_PORT" =~ ^[0-9]+$ ]] && [ "$DB_PORT" -ge 1 ] && [ "$DB_PORT" -le 65535 ]; then
    break
  fi
  log_error "Invalid port number (must be 1-65535)."
  DB_PORT=""
done
DB_HOST="${DB_HOST:-127.0.0.1}"

# ------------------------------------------------------------------------------
# STEP 3: Super Administrator Account Configuration
# ------------------------------------------------------------------------------
echo -e "\n${GREEN}${BOLD}╔══════════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}${BOLD}║         👤  STEP 3: SUPER ADMINISTRATOR ACCOUNT                      ║${NC}"
echo -e "${GREEN}${BOLD}╚══════════════════════════════════════════════════════════════════════╝${NC}\n"

prompt_read "${BOLD}Enter Super Admin Username [Default: ${DEF_ADMIN_USER:-admin}]: ${NC}" ADMIN_USERNAME "${DEF_ADMIN_USER:-admin}"
prompt_read "${BOLD}Enter Super Admin Email [Default: ${DEF_ADMIN_EMAIL:-admin@videogallery.internal}]: ${NC}" ADMIN_EMAIL "${DEF_ADMIN_EMAIL:-admin@videogallery.internal}"
ADMIN_FULL_NAME="${ADMIN_FULL_NAME:-مدیر ارشد سیستم (Super Administrator)}"
prompt_read "${BOLD}Enter Super Admin Password [Default: ${DEF_ADMIN_PASS:-admin123}]: ${NC}" ADMIN_INITIAL_PASSWORD "${DEF_ADMIN_PASS:-admin123}" "false"

echo ""
log_info "Installation Summary:"
log_info "  • Install Directory : ${INSTALL_DIR}"
log_info "  • Panel URL         : ${PUBLIC_SCHEME}://${PANEL_DOMAIN}:${PUBLIC_PORT}"
if [ "$USE_SSL" = "true" ]; then
  log_info "  • Mode              : Nginx Reverse Proxy + Self-Signed HTTPS (Internal Node Port: ${INTERNAL_NODE_PORT})"
else
  log_info "  • Mode              : Direct HTTP on Node.js Port ${INTERNAL_NODE_PORT}"
fi
log_info "  • PostgreSQL        : ${DB_NAME} (user: ${DB_USER}, host: ${DB_HOST}:${DB_PORT})"
log_info "  • Super Admin       : ${ADMIN_USERNAME} (${ADMIN_EMAIL})"
echo ""

# ------------------------------------------------------------------------------
# 4. System Dependencies (Safe APT — Never Upgrades Unrelated Kernels)
# ------------------------------------------------------------------------------
log_step "Installing required system packages..."
if command -v apt-get >/dev/null 2>&1; then
  systemctl stop unattended-upgrades 2>/dev/null || true
  systemctl stop apt-daily.timer 2>/dev/null || true
  systemctl stop apt-daily-upgrade.timer 2>/dev/null || true

  wait_for_dpkg_lock
  # Attempt to finalize any interrupted installs without triggering unrelated removals
  if dpkg --audit 2>/dev/null | grep -q .; then
    log_warning "Found partially configured dpkg packages; attempting dpkg --configure -a..."
    run_clean_root_apt dpkg --configure -a 2>/dev/null || log_warning "dpkg --configure -a reported warnings; continuing..."
  fi

  safe_apt_update

  PKGS=(curl git ca-certificates gnupg openssl postgresql postgresql-contrib postgresql-client)
  if [ "$USE_SSL" = "true" ]; then
    PKGS+=(nginx)
  fi

  if ! safe_apt_install "${PKGS[@]}"; then
    log_error "Could not install required packages via apt-get."
    echo -e "${YELLOW}Fix any broken system packages (e.g. linux-image-*) and re-run install.sh as root.${NC}"
    exit 1
  fi
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y curl git ca-certificates openssl postgresql-server postgresql-contrib $([ "$USE_SSL" = "true" ] && echo "nginx")
else
  log_warning "Unsupported package manager. Ensure Node.js 20+, git, openssl, and PostgreSQL are installed."
fi

# ------------------------------------------------------------------------------
# 5. Node.js 20/22 LTS Installation (with Prebuilt Binary Fallback)
# ------------------------------------------------------------------------------
node_meets_engine() {
  local ver major minor
  ver=$(node -v 2>/dev/null | sed 's/^v//' || true)
  [ -z "$ver" ] && return 1
  major=$(echo "$ver" | cut -d. -f1)
  minor=$(echo "$ver" | cut -d. -f2)
  major=${major:-0}
  minor=${minor:-0}
  if [ "$major" -eq 20 ] && [ "$minor" -ge 19 ]; then
    return 0
  fi
  if [ "$major" -eq 22 ] && [ "$minor" -ge 12 ]; then
    return 0
  fi
  if [ "$major" -gt 22 ]; then
    return 0
  fi
  return 1
}

if ! node_meets_engine; then
  CURRENT_NODE=$(node -v 2>/dev/null || echo "not installed")
  log_step "Installing Node.js 22 LTS (current: ${CURRENT_NODE}; Vite 8 / Rolldown requires ^20.19.0 or >=22.12.0)..."
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1 || true
    safe_apt_install nodejs || true
  fi

  if ! node_meets_engine; then
    log_warning "Falling back to official Node.js 22 LTS binary tarball..."
    ARCH=$(uname -m)
    case "$ARCH" in
      x86_64) NODE_ARCH="x64" ;;
      aarch64|arm64) NODE_ARCH="arm64" ;;
      *) NODE_ARCH="x64" ;;
    esac
    NODE_DIST="node-v22.14.0-linux-${NODE_ARCH}"
    rm -rf "/tmp/${NODE_DIST}" "/tmp/${NODE_DIST}.tar.xz"
    curl -fsSL "https://nodejs.org/dist/v22.14.0/${NODE_DIST}.tar.xz" -o "/tmp/${NODE_DIST}.tar.xz"
    tar -xJf "/tmp/${NODE_DIST}.tar.xz" -C /usr/local --strip-components=1
    rm -f "/tmp/${NODE_DIST}.tar.xz"
  fi
fi
log_success "Node.js $(node -v) ready."

# ------------------------------------------------------------------------------
# 6. Clone or Update VideoGallery Repository (strictly verifies origin URL!)
# ------------------------------------------------------------------------------
log_step "Fetching VideoGallery repository into ${INSTALL_DIR}..."
if [ -d "${INSTALL_DIR}/.git" ]; then
  EXISTING_ORIGIN="$(git -C "${INSTALL_DIR}" remote get-url origin 2>/dev/null || true)"
  if ! echo "${EXISTING_ORIGIN}" | grep -qi "VideoGallery"; then
    log_error "Directory '${INSTALL_DIR}' already contains a DIFFERENT git repository: ${EXISTING_ORIGIN}"
    log_error "Refusing to overwrite or pull another panel. Choose a clean folder with: VIDEOGALLERY_DIR=/opt/videogallery"
    exit 1
  fi
  git -C "${INSTALL_DIR}" fetch --prune origin main || true
  git -C "${INSTALL_DIR}" merge --ff-only origin/main || log_warning "Could not fast-forward git repo; keeping existing files."
else
  if [ -d "${INSTALL_DIR}" ] && [ -n "$(ls -A "${INSTALL_DIR}" 2>/dev/null || true)" ]; then
    log_error "Directory '${INSTALL_DIR}' already exists and is not empty. Choose another directory with VIDEOGALLERY_DIR=/opt/videogallery"
    exit 1
  fi
  mkdir -p "$(dirname "${INSTALL_DIR}")"
  git clone --branch main "${REPO_URL}" "${INSTALL_DIR}"
fi

# Restore any deleted/empty tracked files (e.g. missing index.html after interrupted update)
# without overwriting user-modified files, .env, or runtime data stores.
if [ -d "${INSTALL_DIR}/.git" ]; then
  RESTORED_COUNT=0
  while IFS= read -r -d '' missing_file; do
    [ -z "${missing_file}" ] && continue
    git -C "${INSTALL_DIR}" checkout HEAD -- "${missing_file}" >/dev/null 2>&1 && RESTORED_COUNT=$((RESTORED_COUNT + 1)) || true
  done < <(git -C "${INSTALL_DIR}" ls-files --deleted -z 2>/dev/null || true)

  for req_file in index.html package.json vite.config.ts tsconfig.json server.ts src/main.tsx; do
    if [ ! -s "${INSTALL_DIR}/${req_file}" ]; then
      log_warning "Required project file '${req_file}' is missing or empty; restoring from git HEAD..."
      git -C "${INSTALL_DIR}" checkout HEAD -- "${req_file}" >/dev/null 2>&1 || true
      RESTORED_COUNT=$((RESTORED_COUNT + 1))
    fi
  done

  if [ "${RESTORED_COUNT}" -gt 0 ]; then
    log_warning "Restored ${RESTORED_COUNT} missing/empty tracked file(s) from repository HEAD."
  fi

  if [ ! -s "${INSTALL_DIR}/index.html" ]; then
    log_error "Entry file '${INSTALL_DIR}/index.html' is still missing or empty after git restore."
    log_error "Check repository state with: git -C '${INSTALL_DIR}' status"
    exit 1
  fi
fi

# ------------------------------------------------------------------------------
# 7. PostgreSQL Service & Database Provisioning (Verified TCP Auth)
# ------------------------------------------------------------------------------
log_step "Configuring PostgreSQL database '${DB_NAME}' and user '${DB_USER}'..."
if command -v psql >/dev/null 2>&1 || systemctl list-unit-files 'postgresql*' 2>/dev/null | grep -q postgresql; then
  systemctl enable --now postgresql 2>/dev/null || service postgresql start 2>/dev/null || true
  # Also ensure Debian/Ubuntu versioned clusters are started if present
  if command -v pg_ctlcluster >/dev/null 2>&1 && command -v pg_lsclusters >/dev/null 2>&1; then
    while read -r pg_ver pg_cluster _pg_port pg_status _; do
      if [ -n "${pg_ver:-}" ] && [ -n "${pg_cluster:-}" ] && [ "${pg_status:-}" != "online" ]; then
        systemctl enable --now "postgresql@${pg_ver}-${pg_cluster}" 2>/dev/null || \
          pg_ctlcluster "${pg_ver}" "${pg_cluster}" start 2>/dev/null || true
      fi
    done < <(pg_lsclusters --no-header 2>/dev/null || true)
  fi

  PG_READY=false
  PG_ADMIN_PORT="$DB_PORT"
  for _ in $(seq 1 25); do
    if sudo -u postgres psql -p "$DB_PORT" -tAc "SELECT 1;" >/dev/null 2>&1; then
      PG_READY=true
      PG_ADMIN_PORT="$DB_PORT"
      break
    fi
    if sudo -u postgres psql -tAc "SELECT 1;" >/dev/null 2>&1; then
      PG_READY=true
      PG_ADMIN_PORT=$(sudo -u postgres psql -tAc "SHOW port;" 2>/dev/null | tr -d '[:space:]' || echo "$DB_PORT")
      [ -z "$PG_ADMIN_PORT" ] && PG_ADMIN_PORT="$DB_PORT"
      break
    fi
    sleep 1
  done

  if [ "$PG_READY" != "true" ]; then
    log_error "PostgreSQL did not become ready on port ${DB_PORT}."
    log_error "Check status with: systemctl status postgresql && pg_lsclusters"
    exit 1
  fi

  if [ "$PG_ADMIN_PORT" != "$DB_PORT" ]; then
    log_warning "PostgreSQL is currently listening on port ${PG_ADMIN_PORT} (requested ${DB_PORT}); using ${PG_ADMIN_PORT} for provisioning."
  fi

  DB_PASS_SQL="${DB_PASSWORD//\'/\'\'}"
  sudo -u postgres psql -p "$PG_ADMIN_PORT" -v ON_ERROR_STOP=1 <<PGSQLEOF
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE USER "${DB_USER}" WITH PASSWORD '${DB_PASS_SQL}';
  ELSE
    ALTER USER "${DB_USER}" WITH PASSWORD '${DB_PASS_SQL}';
  END IF;
END \$\$;
PGSQLEOF

  if ! sudo -u postgres psql -p "$PG_ADMIN_PORT" -lqt | cut -d \| -f 1 | awk '{$1=$1};1' | grep -qx "${DB_NAME}"; then
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${DB_NAME}\" OWNER \"${DB_USER}\";"
    log_success "Created PostgreSQL database '${DB_NAME}'."
  else
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -v ON_ERROR_STOP=1 -c "ALTER DATABASE \"${DB_NAME}\" OWNER TO \"${DB_USER}\";"
  fi
  sudo -u postgres psql -p "$PG_ADMIN_PORT" -v ON_ERROR_STOP=1 -c "GRANT ALL PRIVILEGES ON DATABASE \"${DB_NAME}\" TO \"${DB_USER}\";"
  sudo -u postgres psql -p "$PG_ADMIN_PORT" -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "GRANT ALL ON SCHEMA public TO \"${DB_USER}\";" >/dev/null 2>&1 || true

  # Verify real TCP password authentication matches DB_PASSWORD before writing .env
  PG_TCP_OK=false
  if PGPASSWORD="${DB_PASSWORD}" psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -tAc "SELECT 1;" >/dev/null 2>&1; then
    PG_TCP_OK=true
  else
    # Retry once with explicit ALTER USER against the exact requested port
    sudo -u postgres psql -p "$DB_PORT" -v ON_ERROR_STOP=1 -c "ALTER USER \"${DB_USER}\" WITH PASSWORD '${DB_PASS_SQL}';" >/dev/null 2>&1 || true
    if PGPASSWORD="${DB_PASSWORD}" psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -tAc "SELECT 1;" >/dev/null 2>&1; then
      PG_TCP_OK=true
    fi
  fi

  if [ "$PG_TCP_OK" != "true" ]; then
    PG_HBA_PATH=$(sudo -u postgres psql -p "$PG_ADMIN_PORT" -tAc "SHOW hba_file;" 2>/dev/null | tr -d '[:space:]' || echo "/etc/postgresql/*/main/pg_hba.conf")
    log_error "TCP password authentication test failed for '${DB_USER}' at ${DB_HOST}:${DB_PORT}/${DB_NAME}."
    log_error "Check that PostgreSQL listens on ${DB_HOST}:${DB_PORT} and that ${PG_HBA_PATH} allows password auth (scram-sha-256 or md5) for 127.0.0.1/32."
    exit 1
  fi
  log_success "Verified TCP PostgreSQL authentication for '${DB_USER}' on ${DB_HOST}:${DB_PORT}."

  if [ -f "${INSTALL_DIR}/backend/schema.sql" ]; then
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -d "${DB_NAME}" -f "${INSTALL_DIR}/backend/schema.sql" >/dev/null 2>&1 || \
      PGPASSWORD="${DB_PASSWORD}" psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -f "${INSTALL_DIR}/backend/schema.sql" >/dev/null 2>&1 || \
      log_warning "Schema auto-apply had warnings (server will finish initialization on boot)."
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -d "${DB_NAME}" -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO \"${DB_USER}\";" >/dev/null 2>&1 || true
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -d "${DB_NAME}" -c "GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO \"${DB_USER}\";" >/dev/null 2>&1 || true
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -d "${DB_NAME}" -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO \"${DB_USER}\";" >/dev/null 2>&1 || true
    sudo -u postgres psql -p "$PG_ADMIN_PORT" -d "${DB_NAME}" -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO \"${DB_USER}\";" >/dev/null 2>&1 || true
    log_success "Database schema applied and ownership assigned to '${DB_USER}'."
  fi
else
  log_error "PostgreSQL is not installed or no postgresql service was found."
  exit 1
fi

# ------------------------------------------------------------------------------
# 8. Write Environment Configuration (.env)
# ------------------------------------------------------------------------------
log_step "Writing environment configuration (${INSTALL_DIR}/.env)..."
EXISTING_JWT=""
EXISTING_VAULT=""
if [ -f "${INSTALL_DIR}/.env" ]; then
  EXISTING_JWT=$(grep -E "^JWT_SECRET=" "${INSTALL_DIR}/.env" 2>/dev/null | head -n1 | cut -d'=' -f2- || true)
  EXISTING_VAULT=$(grep -E "^VAULT_SECRET=" "${INSTALL_DIR}/.env" 2>/dev/null | head -n1 | cut -d'=' -f2- || true)
fi
JWT_SECRET="${EXISTING_JWT:-$(openssl rand -hex 32)}"
VAULT_SECRET="${EXISTING_VAULT:-$(openssl rand -hex 32)}"

cat > "${INSTALL_DIR}/.env" <<EOF
NODE_ENV=production
HOST=0.0.0.0
PANEL_DOMAIN=${PANEL_DOMAIN}
USE_SSL=${USE_SSL}
PANEL_SSL_PORT=${PANEL_SSL_PORT}
APP_PORT=${INTERNAL_NODE_PORT}
FRONTEND_PORT=${INTERNAL_NODE_PORT}
PORT=${INTERNAL_NODE_PORT}

DB_HOST=${DB_HOST}
DB_PORT=${DB_PORT}
DB_NAME=${DB_NAME}
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASSWORD}

ADMIN_USERNAME=${ADMIN_USERNAME}
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_FULL_NAME="${ADMIN_FULL_NAME}"
ADMIN_INITIAL_PASSWORD=${ADMIN_INITIAL_PASSWORD}

JWT_SECRET=${JWT_SECRET}
VAULT_SECRET=${VAULT_SECRET}

GITHUB_REPO=shahbazimasoud/VideoGalleryLive
GITHUB_BRANCH=main
GITHUB_TOKEN=
EOF
chmod 600 "${INSTALL_DIR}/.env"
log_success "Saved ${INSTALL_DIR}/.env"

# ------------------------------------------------------------------------------
# 9. Install Dependencies & Build Production Bundle
# ------------------------------------------------------------------------------
log_step "Installing Node.js dependencies and building VideoGallery..."
MEM_TOTAL_MB=$(awk '/MemTotal:/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo "2048")
SWAP_TOTAL_MB=$(awk '/SwapTotal:/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo "0")
NODE_HEAP_OPT=""
if [ "${MEM_TOTAL_MB}" -lt 2048 ] && [ "${SWAP_TOTAL_MB}" -lt 512 ]; then
  log_warning "Low memory detected (${MEM_TOTAL_MB} MB RAM, ${SWAP_TOTAL_MB} MB swap). Using conservative Node heap limit to avoid stalls."
  NODE_HEAP_OPT="--max-old-space-size=1024"
fi

NPM_EXTRA_ARGS=(
  --no-audit
  --no-fund
  --progress=false
  --loglevel=info
  --maxsockets=6
  --fetch-retries=3
  --fetch-retry-mintimeout=3000
  --fetch-retry-maxtimeout=15000
  --fetch-timeout=60000
)
if [ -n "${NPM_REGISTRY:-}" ]; then
  log_info "Using custom npm registry: ${NPM_REGISTRY}"
  NPM_EXTRA_ARGS+=("--registry=${NPM_REGISTRY}")
fi

verify_native_bins() {
  [ -x "${INSTALL_DIR}/node_modules/.bin/vite" ] || return 1
  [ -x "${INSTALL_DIR}/node_modules/.bin/esbuild" ] || return 1
  NODE_OPTIONS="--dns-result-order=ipv4first" "${INSTALL_DIR}/node_modules/.bin/esbuild" --version >/dev/null 2>&1 || return 1
  NODE_OPTIONS="--dns-result-order=ipv4first" "${INSTALL_DIR}/node_modules/.bin/vite" --version >/dev/null 2>&1 || return 1
  return 0
}

run_clean_npm_install() {
  local clean_cache="${1:-false}"
  if [ "$clean_cache" = "true" ]; then
    rm -rf "${INSTALL_DIR}/node_modules" "${INSTALL_DIR}/dist" "${INSTALL_DIR}/package-lock.json"
    npm cache clean --force >/dev/null 2>&1 || true
  fi
  NODE_OPTIONS="--dns-result-order=ipv4first ${NODE_HEAP_OPT}" \
    timeout --foreground 600 npm --prefix "${INSTALL_DIR}" install "${NPM_EXTRA_ARGS[@]}"
  # Ensure esbuild native binary is finalized even when npm 11 allowScripts skips postinstall
  if [ -f "${INSTALL_DIR}/node_modules/esbuild/install.js" ]; then
    node "${INSTALL_DIR}/node_modules/esbuild/install.js" >/dev/null 2>&1 || true
  fi
}

BUILD_LOG="/tmp/videogallery-build.log"

run_production_build() {
  local opts="--dns-result-order=ipv4first ${NODE_HEAP_OPT}"
  local rc=0
  : > "${BUILD_LOG}"
  if [ ! -s "${INSTALL_DIR}/index.html" ]; then
    log_warning "Entry file '${INSTALL_DIR}/index.html' is missing; attempting restore from git HEAD..."
    git -C "${INSTALL_DIR}" checkout HEAD -- index.html >/dev/null 2>&1 || true
    if [ ! -s "${INSTALL_DIR}/index.html" ]; then
      log_error "Cannot run vite build: '${INSTALL_DIR}/index.html' is missing or empty." | tee -a "${BUILD_LOG}"
      return 2
    fi
  fi
  log_info "Building frontend (vite build)..."
  (CDPATH="" cd "${INSTALL_DIR}" && NODE_OPTIONS="${opts}" ./node_modules/.bin/vite build 2>&1 | tee -a "${BUILD_LOG}") || rc=$?
  if [ "${rc}" -ne 0 ]; then
    return "${rc}"
  fi
  log_info "Building backend (esbuild server.ts)..."
  (CDPATH="" cd "${INSTALL_DIR}" && NODE_OPTIONS="${opts}" ./node_modules/.bin/esbuild server.ts --bundle --platform=node --format=cjs --packages=external --sourcemap --outfile=dist/server.cjs 2>&1 | tee -a "${BUILD_LOG}") || rc=$?
  return "${rc}"
}

print_build_diagnostics() {
  log_error "Build diagnostics (Node: $(node -v 2>/dev/null || echo unknown), Repo: $(git -C "${INSTALL_DIR}" log -n 1 --oneline 2>/dev/null || echo unknown)):"
  if [ -s "${BUILD_LOG}" ]; then
    grep -nE -A 8 'Build failed|ERROR|error during build|UNRESOLVED_IMPORT|PARSE_ERROR|Cannot find|Missing' "${BUILD_LOG}" | head -n 45 || true
    log_error "Full build log saved to: ${BUILD_LOG}"
  fi
  df -h "${INSTALL_DIR}" 2>/dev/null || true
  free -m 2>/dev/null || true
}

if [ "${CLEAN_NODE_MODULES:-false}" = "true" ]; then
  log_info "CLEAN_NODE_MODULES=true requested; removing existing node_modules..."
  rm -rf "${INSTALL_DIR}/node_modules"
elif [ -d "${INSTALL_DIR}/node_modules" ] && ! verify_native_bins; then
  log_warning "Existing node_modules appears incomplete or corrupted (e.g. from an interrupted install). Removing it for a clean reinstall..."
  rm -rf "${INSTALL_DIR}/node_modules"
  npm cache clean --force >/dev/null 2>&1 || true
fi

log_info "Note: '@ldapjs/*' deprecated lines are harmless warnings from upstream."
log_info "Downloading/installing npm packages (usually 1-3 minutes on first run)..."

if ! run_clean_npm_install false; then
  log_warning "First npm install attempt failed or timed out; cleaning cache/node_modules and retrying once..."
  run_clean_npm_install true || {
    log_error "npm install failed. If registry.npmjs.org is slow or blocked on this server, retry with:"
    log_error "  curl -fsSL https://raw.githubusercontent.com/shahbazimasoud/VideoGalleryLive/main/install.sh | sudo env NPM_REGISTRY=https://registry.npmmirror.com bash"
    exit 1
  }
fi

if ! verify_native_bins; then
  log_warning "Native build tools (vite/esbuild) failed health check after install; performing clean cache reinstall..."
  run_clean_npm_install true || exit 1
fi

log_info "Running production build (vite + esbuild)..."
BUILD_RC=0
run_production_build || BUILD_RC=$?
if [ "${BUILD_RC}" -ne 0 ]; then
  log_warning "Production build failed (exit code ${BUILD_RC}). Cleaning node_modules + npm cache and retrying once..."
  run_clean_npm_install true || exit 1
  BUILD_RC2=0
  run_production_build || BUILD_RC2=$?
  if [ "${BUILD_RC2}" -ne 0 ]; then
    log_error "Production build failed again (exit code ${BUILD_RC2})."
    print_build_diagnostics
    if [ "${BUILD_RC2}" -eq 135 ] || [ "${BUILD_RC2}" -eq 139 ]; then
      log_error "Exit code ${BUILD_RC2} indicates SIGBUS/SIGSEGV from a native binary (often Node v24/rolldown mismatch, disk full, or interrupted download)."
      log_error "Try installing with Node.js 22 LTS (nvm or NodeSource) or inspect: node -v && free -m"
    fi
    exit 1
  fi
fi

chmod +x "${INSTALL_DIR}"/*.sh 2>/dev/null || true
log_success "Production build completed."

# ------------------------------------------------------------------------------
# 10. Systemd Service
# ------------------------------------------------------------------------------
log_step "Configuring systemd service (${SERVICE_NAME})..."
cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=VideoGallery Corporate Video Portal (BasePanel)
After=network.target postgresql.service

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/.env
Environment=NODE_ENV=production
ExecStart=$(command -v node) ${INSTALL_DIR}/dist/server.cjs
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now "${SERVICE_NAME}"
log_success "Service ${SERVICE_NAME} started."

# ------------------------------------------------------------------------------
# 11. Optional Nginx Reverse Proxy + Self-Signed HTTPS SSL
# ------------------------------------------------------------------------------
if [ "$USE_SSL" = "true" ] && command -v nginx >/dev/null 2>&1; then
  log_step "Configuring Nginx Reverse Proxy with HTTPS/SSL on port ${PANEL_SSL_PORT}..."
  SSL_DIR="/etc/nginx/ssl"
  SSL_CERT="${SSL_DIR}/videogallery.crt"
  SSL_KEY="${SSL_DIR}/videogallery.key"
  mkdir -p "${SSL_DIR}"

  if [ ! -f "${SSL_CERT}" ] || [ ! -f "${SSL_KEY}" ]; then
    CN_VAL="${PANEL_DOMAIN}"
    if [[ "${PANEL_DOMAIN}" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      SAN="IP:${PANEL_DOMAIN}"
    else
      SAN="DNS:${PANEL_DOMAIN}"
    fi
    openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
      -keyout "${SSL_KEY}" \
      -out "${SSL_CERT}" \
      -subj "/CN=${CN_VAL}/O=VideoGallery" \
      -addext "subjectAltName=${SAN}" >/dev/null 2>&1 || \
    openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
      -keyout "${SSL_KEY}" \
      -out "${SSL_CERT}" \
      -subj "/CN=${CN_VAL}/O=VideoGallery" >/dev/null 2>&1
    chmod 600 "${SSL_KEY}"
  fi

  NGINX_CONF="/etc/nginx/sites-available/videogallery.conf"
  if [ "${PANEL_SSL_PORT}" = "443" ]; then
    REDIRECT_TARGET="https://\$host\$request_uri"
  else
    REDIRECT_TARGET="https://\$host:${PANEL_SSL_PORT}\$request_uri"
  fi
  OTHER_PORT80=false
  if grep -RnE '^\s*listen\s+(\[::\]:)?80(\s|;|default_server)' /etc/nginx/sites-enabled/ 2>/dev/null | grep -vq 'videogallery.conf'; then
    OTHER_PORT80=true
  fi
  HTTP_REDIRECT_BLOCK=""
  if [ "${PANEL_SSL_PORT}" = "443" ] || [ "$OTHER_PORT80" = "false" ]; then
    if [ "$OTHER_PORT80" = "true" ]; then
      HTTP_REDIRECT_BLOCK="server {
    listen 80;
    listen [::]:80;
    server_name ${PANEL_DOMAIN};
    return 301 ${REDIRECT_TARGET};
}
"
    else
      HTTP_REDIRECT_BLOCK="server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    return 301 ${REDIRECT_TARGET};
}
"
    fi
  fi

  cat > "${NGINX_CONF}" <<EOF
${HTTP_REDIRECT_BLOCK}server {
    listen ${PANEL_SSL_PORT} ssl http2;
    listen [::]:${PANEL_SSL_PORT} ssl http2;
    server_name ${PANEL_DOMAIN} _;

    ssl_certificate ${SSL_CERT};
    ssl_certificate_key ${SSL_KEY};
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    error_page 497 301 =301 ${REDIRECT_TARGET};
    client_max_body_size 4G;

    location / {
        proxy_pass http://127.0.0.1:${INTERNAL_NODE_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_request_buffering off;
        proxy_buffering off;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
}
EOF
  mkdir -p /etc/nginx/sites-enabled
  ln -sf "${NGINX_CONF}" /etc/nginx/sites-enabled/videogallery.conf
  if nginx -t >/dev/null 2>&1; then
    systemctl enable nginx >/dev/null 2>&1 || true
    systemctl reload nginx >/dev/null 2>&1 || systemctl restart nginx >/dev/null 2>&1 || true
    log_success "Nginx HTTPS configured on port ${PANEL_SSL_PORT}."
  else
    log_warning "nginx -t reported a configuration issue; check /etc/nginx/sites-available/videogallery.conf."
  fi
fi

# Firewall rule (UFW if active)
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "${PUBLIC_PORT}/tcp" comment 'VideoGallery Web Access' >/dev/null 2>&1 || true
  if [ "$USE_SSL" = "true" ] && [ -n "${HTTP_REDIRECT_BLOCK:-}" ]; then
    ufw allow "80/tcp" comment 'VideoGallery HTTP Redirect' >/dev/null 2>&1 || true
  fi
  log_success "UFW rule allowed for TCP port ${PUBLIC_PORT}."
fi

# ------------------------------------------------------------------------------
# 12. Health Check & Final Summary
# ------------------------------------------------------------------------------
log_step "Verifying VideoGallery health..."
HEALTH_OK=false
for _ in $(seq 1 15); do
  if curl -fsS --connect-timeout 2 "http://127.0.0.1:${INTERNAL_NODE_PORT}/api/health" >/dev/null 2>&1; then
    HEALTH_OK=true
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" = "true" ]; then
  log_success "VideoGallery v${PANEL_VERSION} is healthy and responding!"
else
  log_warning "Health check timed out. Check logs with: journalctl -u ${SERVICE_NAME} -n 50 --no-pager"
fi

echo -e "\n${GREEN}${BOLD}======================================================================${NC}"
echo -e "${GREEN}${BOLD}  VideoGallery v${PANEL_VERSION} Installation Complete!${NC}"
echo -e "${GREEN}${BOLD}======================================================================${NC}"
echo -e "  • ${BOLD}Public Gallery:${NC}   ${CYAN}${PUBLIC_SCHEME}://${PANEL_DOMAIN}:${PUBLIC_PORT}/${NC}"
echo -e "  • ${BOLD}Admin Login:${NC}      ${CYAN}${PUBLIC_SCHEME}://${PANEL_DOMAIN}:${PUBLIC_PORT}/login${NC}"
echo -e "  • ${BOLD}Internal Port:${NC}    ${INTERNAL_NODE_PORT} (127.0.0.1)"
echo -e "  • ${BOLD}PostgreSQL:${NC}       DB: ${DB_NAME} | User: ${DB_USER} | Port: ${DB_PORT}"
echo -e "  • ${BOLD}DB Password:${NC}      ${DB_PASSWORD}"
echo -e "  • ${BOLD}Super Admin User:${NC} ${YELLOW}${ADMIN_USERNAME}${NC} (${ADMIN_EMAIL})"
echo -e "  • ${BOLD}Admin Password:${NC}   ${YELLOW}${ADMIN_INITIAL_PASSWORD}${NC}"
echo -e "  • ${BOLD}Install Path:${NC}     ${INSTALL_DIR}"
echo -e "  • ${BOLD}Restart Command:${NC}  systemctl restart ${SERVICE_NAME}$([ "$USE_SSL" = "true" ] && echo " && systemctl restart nginx")"
echo -e "  • ${BOLD}Logs Command:${NC}     journalctl -u ${SERVICE_NAME} -f"
echo -e "  • ${BOLD}Uninstall:${NC}        curl -fsSL https://raw.githubusercontent.com/shahbazimasoud/VideoGalleryLive/main/uninstall.sh | sudo bash"
echo -e "${GREEN}${BOLD}======================================================================${NC}\n"
