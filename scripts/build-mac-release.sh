#!/usr/bin/env bash
# Builds the Mac app the way releases ship it: build/Tickover.zip, plus build/appcast.xml for Sparkle
# when SPARKLE_PRIVATE_KEY (the base64 EdDSA key) is set.
# Usage: scripts/build-mac-release.sh <version> <build number>
set -euo pipefail

version="$1"
build_number="$2"
repo="${GITHUB_REPOSITORY:-adrianjost/Tickover}"
cd "$(dirname "$0")/.."

xcodebuild -project macos/Tickover.xcodeproj -scheme Tickover -configuration Release \
  -derivedDataPath build/DerivedData build \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build_number" \
  SPARKLE_FEED_URL="https://github.com/$repo/releases/latest/download/appcast.xml"

app=build/DerivedData/Build/Products/Release/Tickover.app

# Re-sign the app (not its frameworks) with a designated requirement that only checks the bundle
# identifier. Ad-hoc signatures change with every build, so with the default requirement macOS would
# ask for Keychain access again after each update.
codesign --force --sign - --options runtime --preserve-metadata=entitlements \
  --requirements macos/Signing.req "$app"
codesign --verify --deep --strict "$app"
codesign --display --requirements - "$app"

rm -f build/Tickover.zip build/appcast.xml
ditto -c -k --keepParent "$app" build/Tickover.zip

if [ -z "${SPARKLE_PRIVATE_KEY:-}" ]; then
  echo "SPARKLE_PRIVATE_KEY is not set, skipping the appcast."
  exit 0
fi

sign_update=$(find build/DerivedData/SourcePackages/artifacts -path '*/bin/sign_update' -type f | head -n 1)
key_file=$(mktemp)
trap 'rm -f "$key_file"' EXIT
printf '%s' "$SPARKLE_PRIVATE_KEY" >"$key_file"
# Prints: sparkle:edSignature="..." length="..."
enclosure_attributes=$("$sign_update" --ed-key-file "$key_file" build/Tickover.zip)

# Check the signature against the public key in the app, so a wrong key fails here and not on users' Macs.
signature=$(sed -E 's/.*sparkle:edSignature="([^"]+)".*/\1/' <<<"$enclosure_attributes")
public_key=$(/usr/libexec/PlistBuddy -c "Print :SUPublicEDKey" "$app/Contents/Info.plist")
xcrun swift scripts/verify-ed-signature.swift "$public_key" "$signature" build/Tickover.zip

tag="v$version"
cat >build/appcast.xml <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Tickover</title>
    <item>
      <title>$tag</title>
      <pubDate>$(LC_ALL=C date -u "+%a, %d %b %Y %H:%M:%S +0000")</pubDate>
      <sparkle:version>$build_number</sparkle:version>
      <sparkle:shortVersionString>$version</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>14.0</sparkle:minimumSystemVersion>
      <sparkle:fullReleaseNotesLink>https://github.com/$repo/releases</sparkle:fullReleaseNotesLink>
      <enclosure url="https://github.com/$repo/releases/download/$tag/Tickover.zip" type="application/octet-stream" $enclosure_attributes />
    </item>
  </channel>
</rss>
XML
cat build/appcast.xml
