#!/usr/bin/env bash
# The oldest app that needs no update, as of release VERSION: the first
# release that holds the last change under android/ made up to VERSION.
# Every release ships an APK, but only those that changed the app make the
# map offer an update. To offer one without a code change, edit
# android/UPDATE. Needs the full history with tags; prints nothing if the
# release or the change is not found.
# usage: scripts/apk-min.sh VERSION
set -euo pipefail
ver=${1:?usage: apk-min.sh VERSION}
# releases are tagged vX; the app had its own android-vX for 1.0.x
ref=
for t in "v$ver" "android-v$ver"; do
  if ref=$(git rev-parse -q --verify "refs/tags/$t^{commit}"); then break; fi
done
[[ -n "$ref" ]] || exit 0
sha=$(git log -1 --format=%H "$ref" -- android/)
[[ -n "$sha" ]] || exit 0
vers=$(git tag --contains "$sha" | sed -nE 's/^(android-)?v([0-9]+(\.[0-9]+)*)$/\2/p' | sort -V)
[[ -n "$vers" ]] || exit 0
# the 0.x site tags cut while the app had its own numbering hold no APK:
# once a 1.x release holds the change, the 0.x ones don't count
if grep -qv '^0\.' <<<"$vers"; then vers=$(grep -v '^0\.' <<<"$vers"); fi
head -1 <<<"$vers"
