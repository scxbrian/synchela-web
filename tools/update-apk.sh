#!/usr/bin/env bash
# Puts a new Android version on the website: tools/update-apk.sh 1.0.37
# Downloads that release's APK to this PC, checks it is whole and really that version, and
# replaces apk/SyncHela.apk and apk/version.txt. Commit and push to publish. The site itself
# never talks to GitHub: it hands out the file in this folder.
set -euo pipefail
version="${1:?which version? e.g. tools/update-apk.sh 1.0.37}"
repo="scxbrian/synchela-mobile"
name="SyncHela-$version.apk"
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

gh release download "v$version" -R "$repo" -p "$name" -D "$tmp"
want="$(gh release view "v$version" -R "$repo" --json assets -q ".assets[] | select(.name == \"$name\") | .digest")"
got="sha256:$(sha256sum "$tmp/$name" | cut -d' ' -f1)"
[ -n "$want" ] && [ "$want" = "$got" ] || { echo "The download doesn't match the release. Nothing changed." >&2; exit 1; }

aapt="$(ls -d "/c/Program Files (x86)/Android/android-sdk/build-tools"/*/aapt2.exe | tail -1)"
"$aapt" dump badging "$(cygpath -w "$tmp/$name")" | grep -q "versionName='$version'" \
  || { echo "The APK inside isn't version $version. Nothing changed." >&2; exit 1; }

cp "$tmp/$name" "$here/apk/SyncHela.apk"
printf '%s\n' "$version" > "$here/apk/version.txt"
echo "The website's download is now $version. Commit and push apk/ to publish it."
