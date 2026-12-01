# Build context is the repository root:
#   docker build -f server/Dockerfile -t ghcr.io/adrianjost/tickover-server .
# The web page is the same on every platform, so it is built natively.
FROM --platform=$BUILDPLATFORM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS web
WORKDIR /src
COPY src ./src
COPY macos/Tickover/Assets.xcassets/AppIcon.appiconset/icon_256x256@2x.png ./icon.png
COPY macos/Tickover/Assets.xcassets/AppIcon.appiconset/icon_128x128@2x.png ./icon-256.png
RUN bun build src/web/index.ts --target=browser --outdir=/public \
  && cp src/web/index.html src/web/theme.js src/web/web.css src/web/manifest.json src/web/sw.js \
    src/mainview/index.css icon.png icon-256.png /public/ \
  && version=$(cat /public/* | sha256sum | cut -c1-12) \
  && sed -i "s/__VERSION__/$version/" /public/sw.js

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
RUN apk add --no-cache su-exec
WORKDIR /app
COPY server/server.ts server/entrypoint.sh ./
COPY --from=web /public ./public
ENV PORT=8080 DB_PATH=/data/time-tracking.db NODE_ENV=production BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
VOLUME /data
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://localhost:8080/health || exit 1
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["bun", "server.ts"]
