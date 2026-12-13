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
ARG VITE_YACI_INDEXER_URL=http://localhost:18080/api/v1/
ARG VITE_PLATFORM_TREASURY=addr_test1qqe3y4mhhknw3pgz508gfc3truxq24xx3je84fzvc0pqt68mxzmnsw8lmd9a9kxude7twv30s4f4gdc3xksv50fnk8vsfvruem
ARG VITE_SETTLEMENT_KEY_HASH=
ENV VITE_YACI_INDEXER_URL=$VITE_YACI_INDEXER_URL VITE_PLATFORM_TREASURY=$VITE_PLATFORM_TREASURY VITE_SETTLEMENT_KEY_HASH=$VITE_SETTLEMENT_KEY_HASH
WORKDIR /app
COPY web/package*.json ./web/
COPY --from=offchain /app/off-chain/package*.json ./off-chain/
COPY --from=offchain /app/off-chain/dist ./off-chain/dist
WORKDIR /app/web
RUN npm ci
COPY web/ ./
COPY simulation/loans.mjs /app/simulation/loans.mjs
RUN npm run build

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80
