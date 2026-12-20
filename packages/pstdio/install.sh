#!/usr/bin/env sh
set -e

REPO="pufflyai/prompt-studio"
BIN_NAME="pstdio"
# Installs the newest stable release. A nightly release rewrites this to its own tag.
RELEASE_URL="https://github.com/${REPO}/releases/latest/download"

is_musl() {
  if command -v ldd >/dev/null 2>&1; then
    ldd /bin/sh 2>/dev/null | grep -qi musl && return 0
  fi
  return 1
}

detect_platform() {
  OS=$(uname -s)
  ARCH=$(uname -m)

  case "$OS" in
    Darwin)
      case "$ARCH" in
        arm64)  echo "darwin-arm64" ;;
        x86_64) echo "darwin-x64" ;;
        *)      echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
      esac
      ;;
    Linux)
      if is_musl; then
        echo "Unsupported Linux libc: musl" >&2
        exit 1
      fi
      case "$ARCH" in
        x86_64)        echo "linux-x64" ;;
        aarch64|arm64) echo "linux-arm64" ;;
        *)             echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
      esac
      ;;
    *)
      echo "Unsupported OS: $OS" >&2
      exit 1
      ;;
  esac
}

download() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$2" "$1"
  else
    echo "Error: curl or wget is required to download pst." >&2
    exit 1
  fi
}

verify_checksum() {
  ASSET="$1"
  CHECKED_FILE="$2"
  CHECKSUMS_URL="${RELEASE_URL}/checksums.sha256"
  CHECKSUMS_FILE=$(mktemp)

  download "$CHECKSUMS_URL" "$CHECKSUMS_FILE" 2>/dev/null || {
    echo "Warning: Could not download checksums file, skipping verification." >&2
    rm -f "$CHECKSUMS_FILE"
    return 0
  }

  EXPECTED=$(grep "$ASSET" "$CHECKSUMS_FILE" | awk '{print $1}')
  rm -f "$CHECKSUMS_FILE"

  if [ -z "$EXPECTED" ]; then
    echo "Warning: No checksum found for $ASSET, skipping verification." >&2
    return 0
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$CHECKED_FILE" | awk '{print $1}')
  elif command -v shasum >/dev/null 2>&1; then
    ACTUAL=$(shasum -a 256 "$CHECKED_FILE" | awk '{print $1}')
  else
    echo "Warning: sha256sum/shasum not found, skipping checksum verification." >&2
    return 0
  fi

  if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Error: Checksum mismatch for $ASSET" >&2
    echo "  Expected: $EXPECTED" >&2
    echo "  Actual:   $ACTUAL" >&2
    rm -f "$CHECKED_FILE"
    exit 1
  fi

  echo "Checksum verified."
}

PLATFORM=$(detect_platform)
ASSET="${BIN_NAME}-${PLATFORM}"
URL="${RELEASE_URL}/${ASSET}"

# Prefer /usr/local/bin if writable, otherwise ~/.local/bin
if [ -w /usr/local/bin ]; then
  INSTALL_DIR="/usr/local/bin"
else
  INSTALL_DIR="${HOME}/.local/bin"
  mkdir -p "$INSTALL_DIR"
fi

DEST="${INSTALL_DIR}/${BIN_NAME}"

# Retain the published asset name and the original command for existing scripts.
if [ -L "$DEST" ] || { [ -e "$DEST" ] && [ ! -f "$DEST" ]; }; then
  echo "Refusing to replace $DEST. Check the existing installation first." >&2
  exit 1
fi

# Previous standalone downloads predate install receipts. Check for both
# embedded runtime strings without running an unknown program from PATH.
if [ -f "$DEST" ] && ! {
  LC_ALL=C grep -aFq 'PSTDIO_DISABLE_EMBED_MANIFEST' "$DEST" &&
  LC_ALL=C grep -aFq 'pstdio serve:' "$DEST"
}; then
  echo "Refusing to overwrite an unrecognized command at $DEST." >&2
  exit 1
fi

echo "Downloading pst for ${PLATFORM}..."
STAGED=$(mktemp "${INSTALL_DIR}/.pst-install.XXXXXX")
trap 'rm -f "$STAGED"' EXIT
download "$URL" "$STAGED"
verify_checksum "$ASSET" "$STAGED"
chmod 755 "$STAGED"
mv -f "$STAGED" "$DEST"

COMMAND="${INSTALL_DIR}/pst"
if [ ! -e "$COMMAND" ] && [ ! -L "$COMMAND" ] && ! command -v pst >/dev/null 2>&1; then
  ln -s "$BIN_NAME" "$COMMAND"
fi
if [ ! "$COMMAND" -ef "$DEST" ]; then
  echo "An existing pst command was left in place. Use $DEST to run Prompt Studio." >&2
  COMMAND="$DEST"
fi
echo "Installed Prompt Studio CLI at $COMMAND"

# Verify the binary works
if "$DEST" --version >/dev/null 2>&1; then
  echo "$COMMAND $("$DEST" --version) is ready."
else
  echo "Warning: Prompt Studio CLI installed but --version check failed." >&2
fi

# Remind about PATH if using ~/.local/bin
if [ "$INSTALL_DIR" = "${HOME}/.local/bin" ]; then
  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) ;;
    *) echo "Add ${INSTALL_DIR} to your PATH to use the CLI globally." ;;
  esac
fi
