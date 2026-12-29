#!/bin/bash

set -euo pipefail

# Check if a URL and hash are provided
if [ -z "${1:-}" ] || [ -z "${2:-}" ]; then
    echo "❌ Error: Missing arguments."
    echo "Usage: $0 <URL> <EXPECTED_HASH>"
    exit 1
fi

REMOTE_URL="${1%/}"
EXPECTED_HASH="$2"

# Temporary directory for verification
WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT
VERIFY_DIR="$WORK_DIR/site"
mkdir "$VERIFY_DIR"

# Function to prompt user for installation
install_package() {
    PACKAGE=$1
    if [[ "$OSTYPE" == "linux-gnu"* ]]; then
        echo "💡 Would you like to install '$PACKAGE' now? (y/n)"
        read -r INSTALL_CONFIRM
        if [[ "$INSTALL_CONFIRM" == "y" || "$INSTALL_CONFIRM" == "Y" ]]; then
            if command -v apt &> /dev/null; then
                sudo apt update && sudo apt install -y "$PACKAGE"
            elif command -v yum &> /dev/null; then
                sudo yum install -y "$PACKAGE"
            elif command -v pacman &> /dev/null; then
                sudo pacman -S "$PACKAGE" --noconfirm
            else
                echo "❌ Error: Package manager not detected. Please install $PACKAGE manually."
                exit 1
            fi
        else
            echo "❌ $PACKAGE is required. Please install it manually."
            exit 1
        fi
    elif [[ "$OSTYPE" == "darwin"* ]]; then
        echo "💡 Would you like to install '$PACKAGE' using Homebrew? (y/n)"
        read -r INSTALL_CONFIRM
        if [[ "$INSTALL_CONFIRM" == "y" || "$INSTALL_CONFIRM" == "Y" ]]; then
            if command -v brew &> /dev/null; then
                brew install "$PACKAGE"
            else
                echo "❌ Error: Homebrew is not installed. Install it from https://brew.sh/"
                exit 1
            fi
        else
            echo "❌ $PACKAGE is required. Please install it manually."
            exit 1
        fi
    else
        echo "❌ Unsupported OS. Please install $PACKAGE manually."
        exit 1
    fi
}

# Ensure wget is installed
if ! command -v wget &> /dev/null; then
    echo "❌ Error: 'wget' is required but not installed."
    install_package "wget"
fi

# Ensure jq is installed
if ! command -v jq &> /dev/null; then
    echo "❌ Error: 'jq' (JSON processor) is required but not installed."
    install_package "jq"
fi

echo "🌍 Fetching manifest from: $REMOTE_URL/manifest.json..."

# Download the manifest first
if ! wget -q -O "$VERIFY_DIR/manifest.json" "$REMOTE_URL/manifest.json"; then
    echo "❌ Error: Manifest file not found at $REMOTE_URL/manifest.json"
    exit 1
fi

# The site under test wrote this list, so check every path before using it: plain
# names only, which rules out "..", hidden files, options and other hosts.
FILE_LIST="$WORK_DIR/files"
if ! jq -er '.[] | strings | ltrimstr("/")' "$VERIFY_DIR/manifest.json" > "$FILE_LIST"; then
    echo "❌ Error: The manifest does not list any files."
    exit 1
fi
NAME='[A-Za-z0-9_][A-Za-z0-9._-]*'
if LC_ALL=C grep -qvE "^$NAME(/$NAME)*$" "$FILE_LIST"; then
    echo "❌ Build verification FAILED! The manifest lists a path that no build contains."
    exit 1
fi

echo "📜 Fetching files listed in manifest.json..."
while read -r FILE; do
    mkdir -p "$(dirname "$VERIFY_DIR/$FILE")"
    echo "⬇️  Downloading $FILE..."
    wget -q -O "$VERIFY_DIR/$FILE" "$REMOTE_URL/$FILE"
done < "$FILE_LIST"

# Compute hash for verification
echo "🔍 Computing hash..."
COMPUTED_HASH=$("$(dirname "$0")/hash-dir.sh" "$VERIFY_DIR")

echo "✅ Expected Hash: $EXPECTED_HASH"
echo "🔍 Computed Hash: $COMPUTED_HASH"

# Compare hashes
if [ "$EXPECTED_HASH" != "$COMPUTED_HASH" ]; then
    echo "❌ Build verification FAILED! The downloaded site does not match the expected hash."
    exit 1
fi

# Users open "/" or a deep link, not "/index.html". Both must be the same page.
for PAGE in "" "settings"; do
    if ! wget -q -O "$WORK_DIR/page" "$REMOTE_URL/$PAGE" || ! cmp -s "$WORK_DIR/page" "$VERIFY_DIR/index.html"; then
        echo "❌ Build verification FAILED! $REMOTE_URL/$PAGE is not the verified index.html."
        exit 1
    fi
done

echo "🎉 Build verification SUCCESSFUL! The files that $REMOTE_URL sent to this computer match the expected hash."
echo "   A site can send other files to other visitors. For full certainty, build and run the app yourself."
