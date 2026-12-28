#!/usr/bin/env bash
# AL-Dafter Linux Custom-Drive Installer
#
# Installs the AL-Dafter AppImage onto ANY chosen drive or directory (e.g.
# /mnt/data/AL-Dafter, /media/$USER/Drive/AL-Dafter, or ~/Applications/AL-Dafter)
# using the stable filename `AL-Dafter.AppImage` so built-in auto-updates always
# update in place on that same drive.
#
# Optionally configures a custom workspace data directory on that same drive
# (outside the install folder) so your system root partition stays free.
#
# Usage:
#   ./install-linux.sh [path/to/AL-Dafter-*.AppImage]
#   ./install-linux.sh --appimage ./AL-Dafter-0.22.0.AppImage --dir /mnt/data/AL-Dafter --data-dir /mnt/data/AL-Dafter-Data

set -euo pipefail

APPIMAGE_SRC=""
INSTALL_DIR=""
DATA_DIR=""
NON_INTERACTIVE=0

usage() {
  cat <<'EOF'
AL-Dafter Linux Installer (custom drive / folder support)

Options:
  --appimage <file>   Path to AL-Dafter-*.AppImage (auto-detected in current folder if omitted)
  --dir <folder>      Installation folder on any drive/mount (default: $HOME/Applications/AL-Dafter)
  --data-dir <folder> Optional custom workspace data folder (must be outside --dir)
  --yes               Non-interactive mode (use defaults for unspecified paths)
  -h, --help          Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --appimage) APPIMAGE_SRC="${2:-}"; shift 2 ;;
    --dir) INSTALL_DIR="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --yes|-y) NON_INTERACTIVE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      if [[ -z "$APPIMAGE_SRC" && -f "$1" ]]; then
        APPIMAGE_SRC="$1"; shift
      else
        echo "Unknown option or missing file: $1" >&2
        usage >&2
        exit 1
      fi
      ;;
  esac
done

# Auto-detect AL-Dafter*.AppImage next to the script or in cwd
if [[ -z "$APPIMAGE_SRC" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  for candidate in "$PWD"/AL-Dafter*.AppImage "$SCRIPT_DIR"/AL-Dafter*.AppImage; do
    if [[ -f "$candidate" ]]; then
      APPIMAGE_SRC="$candidate"
      break
    fi
  done
fi

if [[ -z "$APPIMAGE_SRC" || ! -f "$APPIMAGE_SRC" ]]; then
  echo "Error: Could not find an AL-Dafter-*.AppImage file." >&2
  echo "Download AL-Dafter-*.AppImage from GitHub Releases and pass --appimage <file>." >&2
  exit 1
fi

DEFAULT_INSTALL_DIR="${HOME}/Applications/AL-Dafter"
if [[ -z "$INSTALL_DIR" ]]; then
  if [[ "$NON_INTERACTIVE" -eq 1 ]]; then
    INSTALL_DIR="$DEFAULT_INSTALL_DIR"
  else
    echo ""
    echo "AL-Dafter Linux Installer"
    echo "-------------------------"
    echo "Choose any folder or mounted drive (e.g. /mnt/data/AL-Dafter or $DEFAULT_INSTALL_DIR)."
    read -r -p "Install directory [$DEFAULT_INSTALL_DIR]: " INPUT_DIR
    INSTALL_DIR="${INPUT_DIR:-$DEFAULT_INSTALL_DIR}"
  fi
fi

# Expand leading ~
INSTALL_DIR="${INSTALL_DIR/#\~/$HOME}"
if [[ "$INSTALL_DIR" != /* ]]; then
  INSTALL_DIR="$PWD/$INSTALL_DIR"
fi
INSTALL_DIR="${INSTALL_DIR%/}"

if [[ -z "$INSTALL_DIR" || "$INSTALL_DIR" == "/" ]]; then
  echo "Error: Please specify a dedicated subfolder rather than '/'." >&2
  exit 1
fi

if [[ -z "$DATA_DIR" && "$NON_INTERACTIVE" -eq 0 ]]; then
  echo ""
  echo "Optional: Store your workspace database & attachments on a custom drive/folder"
  echo "(must be separate from the install directory so updates never touch your notes)."
  read -r -p "Custom data directory [leave blank for default ~/.local/share/AL-Dafter]: " INPUT_DATA
  DATA_DIR="${INPUT_DATA:-}"
fi

if [[ -n "$DATA_DIR" ]]; then
  DATA_DIR="${DATA_DIR/#\~/$HOME}"
  if [[ "$DATA_DIR" != /* ]]; then
    DATA_DIR="$PWD/$DATA_DIR"
  fi
  DATA_DIR="${DATA_DIR%/}"
  if [[ -z "$DATA_DIR" || "$DATA_DIR" == "/" ]]; then
    echo "Error: Data directory cannot be '/'." >&2
    exit 1
  fi
  if [[ "$DATA_DIR" == "$INSTALL_DIR" || "$DATA_DIR" == "$INSTALL_DIR/"* ]]; then
    echo "Error: Data directory must NOT be inside the installation directory ($INSTALL_DIR)." >&2
    exit 1
  fi
fi

mkdir -p "$INSTALL_DIR"
TARGET_BIN="$INSTALL_DIR/AL-Dafter.AppImage"
TMP_BIN="$INSTALL_DIR/.AL-Dafter.AppImage.tmp.$$"

echo "Installing AL-Dafter to $TARGET_BIN ..."
cp -f "$APPIMAGE_SRC" "$TMP_BIN"
chmod 755 "$TMP_BIN"
mv -f "$TMP_BIN" "$TARGET_BIN"

XDG_DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS_DIR="$XDG_DATA/applications"
ICON_DIR="$XDG_DATA/icons/hicolor/256x256/apps"
mkdir -p "$APPS_DIR" "$ICON_DIR"

# Extract embedded icon if available (non-fatal)
ICON_REF="al-dafter"
TMP_EXTRACT="$(mktemp -d)"
trap 'rm -rf "$TMP_EXTRACT"' EXIT
if (cd "$TMP_EXTRACT" && "$TARGET_BIN" --appimage-extract "usr/share/icons/hicolor/256x256/apps/*.png" >/dev/null 2>&1 || "$TARGET_BIN" --appimage-extract "al-dafter.png" >/dev/null 2>&1); then
  FOUND_ICON="$(find "$TMP_EXTRACT/squashfs-root" -name '*.png' 2>/dev/null | head -n 1 || true)"
  if [[ -n "$FOUND_ICON" && -f "$FOUND_ICON" ]]; then
    cp -f "$FOUND_ICON" "$ICON_DIR/al-dafter.png"
    ICON_REF="$ICON_DIR/al-dafter.png"
  fi
fi

DESKTOP_FILE="$APPS_DIR/al-dafter.desktop"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=AL-Dafter
Comment=Private, offline-first personal workspace
Exec="$TARGET_BIN" %U
TryExec=$TARGET_BIN
Icon=$ICON_REF
Terminal=false
StartupNotify=true
StartupWMClass=AL-Dafter
Categories=Office;Utility;
EOF
chmod 644 "$DESKTOP_FILE"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
fi

if [[ -n "$DATA_DIR" ]]; then
  mkdir -p "$DATA_DIR"
  DEFAULT_CFG_DIR="$XDG_DATA/AL-Dafter"
  mkdir -p "$DEFAULT_CFG_DIR"
  ESCAPED_DATA_DIR="${DATA_DIR//\\/\\\\}"
  ESCAPED_DATA_DIR="${ESCAPED_DATA_DIR//\"/\\\"}"
  printf '{\n  "customDataDir": "%s"\n}\n' "$ESCAPED_DATA_DIR" > "$DEFAULT_CFG_DIR/storage-location.json"
  chmod 600 "$DEFAULT_CFG_DIR/storage-location.json"
  echo "Configured custom workspace data folder: $DATA_DIR"
fi

UNINSTALLER="$INSTALL_DIR/uninstall-al-dafter.sh"
cat > "$UNINSTALLER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
rm -f "$TARGET_BIN" "$DESKTOP_FILE" "$ICON_DIR/al-dafter.png" "$UNINSTALLER"
rmdir "$INSTALL_DIR" 2>/dev/null || true
echo "AL-Dafter binary and launcher removed. Your workspace data was preserved."
EOF
chmod 755 "$UNINSTALLER"

echo ""
echo "Done! AL-Dafter is installed at: $TARGET_BIN"
echo "Launcher created at: $DESKTOP_FILE"
echo "Updates will automatically install in place on this same drive."
echo "To uninstall the binary later (preserving your notes): $UNINSTALLER"
