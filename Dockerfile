# ---------- Stage 1: build ----------
FROM node:20-bookworm-slim AS builder

# better-sqlite3 needs to compile a native addon
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- Stage 2: production ----------
FROM node:20-bookworm-slim AS production

# better-sqlite3 also needs to compile here, since npm ci runs again
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# App bundle (client + server) produced by "npm run build"
COPY --from=builder /app/dist ./dist

# Files the server reads at runtime
COPY firebase-applet-config.json ./firebase-applet-config.json
COPY firestore.rules ./firestore.rules
COPY storage.rules ./storage.rules

# Folders used at runtime (sqlite db file + uploaded media)
RUN mkdir -p /app/uploads /app/public/uploads /app/data

EXPOSE 3000

CMD ["node", "dist/server.cjs"]
