#!/bin/sh
# Prints one SHA-256 hash for a folder, such as a build in dist/.
# It is the hash of a sorted list with the SHA-256 and the path of every file,
# so it changes when a file is added, removed, renamed or edited.
set -eu

if [ $# -ne 1 ] || [ ! -d "$1" ]; then
    echo "Usage: $0 <DIRECTORY>" >&2
    exit 1
fi
cd "$1"

# Anything but plain files would be left out of the hash without a sign, and
# sha256sum escapes odd characters in names differently on each system.
ODD=$(find . ! -type d \( ! -type f -o -name '*[![:print:]]*' -o -name '*\\*' \))
if [ -n "$ODD" ]; then
    echo "❌ Error: cannot hash these entries:" >&2
    echo "$ODD" >&2
    exit 1
fi

# Separate steps instead of a pipe, so that a file that cannot be read stops the
# script in every shell.
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
find . -type f -print0 > "$WORK/files"
if [ ! -s "$WORK/files" ]; then
    echo "❌ Error: there are no files to hash." >&2
    exit 1
fi
LC_ALL=C sort -z "$WORK/files" > "$WORK/sorted"
xargs -0 sha256sum < "$WORK/sorted" > "$WORK/sums"
HASH=$(sha256sum < "$WORK/sums")
echo "${HASH%% *}"
