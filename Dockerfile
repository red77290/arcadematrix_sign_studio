# Multi-arch (linux/amd64, linux/arm64) zero-dependency container for ArcadeMatrix Sign Studio
FROM node:22-alpine

LABEL org.opencontainers.image.title="ArcadeMatrix Sign Studio" \
      org.opencontainers.image.description="2D SVG to VSG1 Vector Sign Compiler, 42-Sign Catalog & 60 FPS 3D HUB75 LED Simulator" \
      org.opencontainers.image.source="https://github.com/red77290/arcadematrix_sign_studio" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

COPY package.json .nojekyll index.html ./
COPY css ./css
COPY src ./src
COPY cli ./cli
COPY signs ./signs
COPY _catalog ./_catalog

# Verify VSG1 binary catalog integrity at build time
RUN node cli/build_catalog.mjs --check && chown -R node:node /app

USER node

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8896

EXPOSE 8896

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8896/api/v1/health >/dev/null || exit 1

CMD ["node", "cli/server.mjs"]
