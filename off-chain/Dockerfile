FROM node:22-alpine AS build
WORKDIR /app
COPY off-chain/package*.json ./
RUN npm ci
COPY off-chain/tsconfig.json ./
COPY off-chain/src ./src
COPY off-chain/scripts ./scripts
COPY blueprint/ ../blueprint/
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY off-chain/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 8090
CMD ["node", "dist/observer.js"]
