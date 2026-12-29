#!/bin/bash

set -euo pipefail

# Check if CID and expected hash are provided
if [ -z "${1:-}" ] || [ -z "${2:-}" ]; then
    echo "❌ Error: Missing arguments."
    echo "Usage: $0 <IPFS_CID> <EXPECTED_HASH>"
    exit 1
fi

IPFS_CID="$1"
EXPECTED_HASH="$2"

# Temporary directory for verification
VERIFY_DIR=$(mktemp -d)
trap 'rm -rf "$VERIFY_DIR"' EXIT

echo "🌍 Downloading the IPFS build: $IPFS_CID..."
if ! ipfs get -o "$VERIFY_DIR/dist" -- "$IPFS_CID" || [ ! -d "$VERIFY_DIR/dist" ]; then
    echo "❌ Failed to download IPFS build!"
    exit 1
fi

# Compute hash for verification
echo "🔍 Computing hash..."
COMPUTED_HASH=$("$(dirname "$0")/hash-dir.sh" "$VERIFY_DIR/dist")

echo "✅ Expected Hash: $EXPECTED_HASH"
echo "🔍 Computed Hash: $COMPUTED_HASH"

if [ "$EXPECTED_HASH" == "$COMPUTED_HASH" ]; then
    echo "🎉 Build verification SUCCESSFUL! The downloaded IPFS build matches the expected hash."
    exit 0
else
    echo "❌ Build verification FAILED! The downloaded IPFS build does not match the expected hash."
    exit 1
fi
