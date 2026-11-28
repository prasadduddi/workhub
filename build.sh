#!/bin/sh
# Builds QuietSignal-web.exe and QuietSignal-Desktop.exe (Windows, 64-bit) plus a native
# binary for local testing. "./build.sh zip" also packages a timestamped zip;
# "./build.sh check" first runs go vet, the Go tests and the browser smoke test.
set -e
cd "$(dirname "$0")"
stamp="$(date +%Y-%m-%d-%H%M)"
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
#   QuietSignal-web.exe          web version (opens in the browser, small console window)
#   QuietSignal-Desktop.exe  desktop version (own window via Edge WebView2, no console)
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.version=$stamp" -o dist/QuietSignal-web.exe .
GOOS=windows GOARCH=amd64 go build -trimpath -tags desktop -ldflags "-s -w -H windowsgui -X main.version=$stamp" -o dist/QuietSignal-Desktop.exe .
go build -trimpath -ldflags "-X main.version=$stamp" -o dist/QuietSignal-local .
cp README.md TESTING.txt dist/
echo "Built dist/QuietSignal-web.exe and dist/QuietSignal-Desktop.exe ($stamp)"
if [ "$1" = zip ]; then
  zip="QuietSignal-$stamp.zip"
  (cd dist && rm -f "$zip" && zip -q "$zip" QuietSignal-web.exe QuietSignal-Desktop.exe TESTING.txt README.md)
  echo "Package: dist/$zip"
fi
