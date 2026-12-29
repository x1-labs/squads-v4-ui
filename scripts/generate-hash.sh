#!/bin/bash

set -euo pipefail

# Define the directory to hash
DIST_DIR="dist"

# Check if the directory exists, if not, build it
if [ ! -d "$DIST_DIR" ]; then
    echo "⚠️  Directory '$DIST_DIR' not found. Running 'yarn build'..."
    yarn build
fi

# Compute hash based on the names and contents of the files in the dist folder
echo "🔍 Computing hash for '$DIST_DIR'..."
COMPUTED_HASH=$("$(dirname "$0")/hash-dir.sh" "$DIST_DIR")

echo "✅ Computed Hash: $COMPUTED_HASH"
