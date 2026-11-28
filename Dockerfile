FROM node:26-bookworm-slim
ARG TARGETARCH
ARG DUCKDB_VERSION=2.0.1
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 MARKET_DB=/app/data/market.sqlite MARKET_DUCKDB_BIN=/usr/local/bin/duckdb
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && curl --fail --location --retry 3 "https://github.com/duckdb/duckdb/releases/download/v${DUCKDB_VERSION}/duckdb-cli-linux-${TARGETARCH}.tar.gz" -o /tmp/duckdb.tar.gz \
    && tar -xzf /tmp/duckdb.tar.gz -C /usr/local/bin duckdb \
    && chmod 755 /usr/local/bin/duckdb \
    && rm /tmp/duckdb.tar.gz && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node backend ./backend
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node scripts ./scripts
RUN mkdir -p data && chown node:node data
USER node
EXPOSE 4173
CMD ["node", "backend/server.mjs"]
