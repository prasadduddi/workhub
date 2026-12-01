#!/bin/sh
# Builds the web version for Windows 7 (and 8 / 8.1): QuietSignal-web-<version>-win7.exe.
# The normal builds need Windows 10 (Go dropped Windows 7 in 1.21), so this one is made
# with go-legacy-win7 (github.com/thongtech/go-legacy-win7), Go with Windows 7 support
# put back. That Go is downloaded once into $WIN7GO_DIR (default ~/sdk/gowin7), checked
# against the checksum below, and used only for this build.
#
#   tools/win7build.sh <version> <output.exe>     e.g. tools/win7build.sh 1.26.2 dist/QuietSignal-web-1.26.2-win7.exe
#
# Its version ends in "-win7": it never updates itself (update.go win7Build), since the
# normal releases wouldn't start on Windows 7.
set -e
ver="$1"; out="$2"
[ -n "$ver" ] && [ -n "$out" ] || { echo "usage: $0 <version> <output.exe>"; exit 2; }
cd "$(dirname "$0")/.."

# Go 1.26 with Windows 7 support (keep the minor version in step with go.mod)
rel=v1.26.11-1
case "$(uname -s)_$(uname -m)" in
  Linux_x86_64)  plat=linux_amd64;  sum=b3aaa2206a79a62d0552485d60240e512555cec701edd4fc0b5ff45644e0c21f ;;
  Darwin_x86_64) plat=darwin_amd64; sum=315e82d5b77b4bb72dcd8d5c44fd8e20c7a6e73492a68fe09e80c0447df988f1 ;;
  Darwin_arm64)  plat=darwin_arm64; sum=60996604cc7fe8c89f1ee218050def2c9bdf562ca860113efa6deb090394f463 ;;
  *) echo "no Windows 7 Go for $(uname -s) $(uname -m)"; exit 1 ;;
esac
dir="${WIN7GO_DIR:-$HOME/sdk/gowin7}/$rel-$plat"
goroot="$dir/go-legacy-win7"
if [ ! -x "$goroot/bin/go" ]; then
  mkdir -p "$dir"
  tgz="$dir/go.tar.gz"
  curl -fsSL -o "$tgz" "https://github.com/thongtech/go-legacy-win7/releases/download/$rel/go-legacy-win7-${rel#v}.$plat.tar.gz"
  got="$( (sha256sum "$tgz" 2>/dev/null || shasum -a 256 "$tgz") | cut -d' ' -f1)"
  [ "$got" = "$sum" ] || { rm -f "$tgz"; echo "checksum mismatch for the Windows 7 Go ($got)"; exit 1; }
  tar -xzf "$tgz" -C "$dir" && rm -f "$tgz"
fi

mkdir -p "$(dirname "$out")"
GOROOT="$goroot" GOTOOLCHAIN=local GOOS=windows GOARCH=amd64 "$goroot/bin/go" build -trimpath \
  -ldflags "-s -w -X main.version=v${ver#v}-win7" -o "$out" .
echo "Built $out (Windows 7, $("$goroot/bin/go" version | cut -d' ' -f3))"
