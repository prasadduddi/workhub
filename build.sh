#!/bin/sh
# Builds QuietSignal-web-<version>.exe and QuietSignal-Desktop-<version>.exe (Windows, 64-bit;
# the version is the newest in static/whatsnew.js) plus a native
# binary for local testing. "./build.sh zip" also packages a timestamped zip;
# "./build.sh win7" also makes the Windows 7 web build (tools/win7build.sh);
# "./build.sh check" first runs go vet, the Go tests and the browser smoke test.
set -e
cd "$(dirname "$0")"
stamp="$(date +%Y-%m-%d-%H%M)"
ver="$(sed -n "s/^  { v: '\([^']*\)'.*/\1/p" static/whatsnew.js | head -1)"
go mod tidy
if [ "$1" = check ]; then
  go vet ./...
  # the Go tests and the browser tests at the same time: the check takes as long as the longer one
  mkdir -p dist
  (go test -count=1 ./... > dist/gotest.log 2>&1; echo $? > dist/gotest.status) &
  ui=0; tools/uitest/run.sh || ui=$?
  wait
  tail -3 dist/gotest.log
  [ "$(cat dist/gotest.status)" = 0 ] || { echo "Go tests failed (dist/gotest.log)"; exit 1; }
  [ "$ui" = 0 ] || exit "$ui"
fi
# Two versions from the same code, always built together:
#   QuietSignal-web-<version>.exe      web version (opens in the browser, small console window)
#   QuietSignal-Desktop-<version>.exe  desktop version (own window via Edge WebView2, no console)
rm -f dist/QuietSignal-web-*.exe dist/QuietSignal-Desktop-*.exe dist/QuietSignal-web.exe dist/QuietSignal-Desktop.exe
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.version=$stamp" -o "dist/QuietSignal-web-$ver.exe" .
GOOS=windows GOARCH=amd64 go build -trimpath -tags desktop -ldflags "-s -w -H windowsgui -X main.version=$stamp" -o "dist/QuietSignal-Desktop-$ver.exe" .
go build -trimpath -ldflags "-X main.version=$stamp" -o dist/QuietSignal-local .
cp README.md TESTING.txt dist/
echo "Built dist/QuietSignal-web-$ver.exe and dist/QuietSignal-Desktop-$ver.exe ($stamp)"
if [ "$1" = win7 ]; then
  rm -f dist/QuietSignal-web-*-win7.exe
  tools/win7build.sh "$ver" "dist/QuietSignal-web-$ver-win7.exe"
fi
if [ "$1" = zip ]; then
  zip="QuietSignal-$stamp.zip"
  (cd dist && rm -f "$zip" && zip -q "$zip" "QuietSignal-web-$ver.exe" "QuietSignal-Desktop-$ver.exe" TESTING.txt README.md)
  echo "Package: dist/$zip"
fi
