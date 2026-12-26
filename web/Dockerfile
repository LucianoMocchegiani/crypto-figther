FROM node:22-alpine AS offchain
WORKDIR /app/off-chain
COPY off-chain/package*.json ./
RUN npm ci
COPY off-chain/tsconfig.json ./
COPY off-chain/src ./src
COPY off-chain/scripts ./scripts
COPY blueprint/ ../blueprint/
RUN npm run build

FROM node:22-alpine AS build
ARG VITE_PLATFORM_TREASURY=addr_test1qr742ejujm4ee60mte4cjlxu3uu2w2sn6vyzvcfcl43z48dlkz7fsgrl0v0kwr5uhlezg6nr9dzg24s9k2ukq9982gjqkzsu7c
ARG VITE_LENDING_SCRIPT_ADDRESS=
ARG VITE_LENDING_STABLE_UNIT=
ARG VITE_LENDING_PUBLISHER_ADDRESS=
ARG VITE_SETTINGS_SEED_TX_HASH=
ARG VITE_SETTINGS_SEED_OUTPUT_INDEX=
ARG VITE_SETTINGS_AUTH_KEY_HASH=
ARG VITE_SETTINGS_APPLY_DELAY_MS=
ARG VITE_CARDANO_NETWORK=preprod
ARG VITE_CARDANO_API_URL=/cardano-api/
ARG VITE_SETTLEMENT_KEY_HASH=
ENV VITE_PLATFORM_TREASURY=$VITE_PLATFORM_TREASURY VITE_CARDANO_NETWORK=$VITE_CARDANO_NETWORK VITE_CARDANO_API_URL=$VITE_CARDANO_API_URL VITE_SETTLEMENT_KEY_HASH=$VITE_SETTLEMENT_KEY_HASH
ENV VITE_LENDING_SCRIPT_ADDRESS=$VITE_LENDING_SCRIPT_ADDRESS VITE_LENDING_STABLE_UNIT=$VITE_LENDING_STABLE_UNIT VITE_LENDING_PUBLISHER_ADDRESS=$VITE_LENDING_PUBLISHER_ADDRESS VITE_SETTINGS_SEED_TX_HASH=$VITE_SETTINGS_SEED_TX_HASH VITE_SETTINGS_SEED_OUTPUT_INDEX=$VITE_SETTINGS_SEED_OUTPUT_INDEX VITE_SETTINGS_AUTH_KEY_HASH=$VITE_SETTINGS_AUTH_KEY_HASH VITE_SETTINGS_APPLY_DELAY_MS=$VITE_SETTINGS_APPLY_DELAY_MS
WORKDIR /app
COPY web/package*.json ./web/
COPY --from=offchain /app/off-chain/package*.json ./off-chain/
COPY --from=offchain /app/off-chain/dist ./off-chain/dist
COPY --from=offchain /app/off-chain/node_modules ./off-chain/node_modules
WORKDIR /app/web
RUN npm ci
COPY web/ ./
COPY simulation/loans.mjs /app/simulation/loans.mjs
RUN npm run build

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/web/dist /usr/share/nginx/html
# Artifact illustrations, served at /artifact/<family>-<variant>.webp (spec/artifact-visual-generation.md D2).
COPY off-chain/art/norm /usr/share/nginx/html/artifact
EXPOSE 80
