# ---------- deps ----------
FROM node:20-alpine AS deps
RUN apk add --no-cache openssl libc6-compat
# npm 11 is required: the lockfile-backed install fails under npm 10 (EUSAGE / out-of-sync lockfile).
RUN npm install -g npm@11
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
RUN npx prisma generate

# ---------- build ----------
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---------- runner ----------
FROM node:20-alpine AS runner
RUN apk add --no-cache openssl libc6-compat curl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=deps /app/node_modules/.prisma ./node_modules/.prisma
COPY package*.json ./
COPY prisma ./prisma
RUN mkdir -p storage/uploads backups && addgroup -S nodejs && adduser -S nodejs -G nodejs && chown -R nodejs:nodejs /app/storage /app/backups
USER nodejs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS http://localhost:3000/api/v1/health || exit 1
CMD ["node", "dist/src/main.js"]
