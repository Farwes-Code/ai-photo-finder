FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY workers/package.json ./workers/

RUN npm install --workspace=packages/shared --workspace=backend

COPY packages/shared ./packages/shared
COPY backend ./backend

RUN npm run build:shared \
    && npx --workspace=backend prisma generate --schema backend/prisma/schema.prisma \
    && npm run build:backend

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/backend/package.json ./backend/
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/prisma ./backend/prisma

EXPOSE 4000

# API by default. The worker service overrides this with: node backend/dist/worker.js
CMD ["node", "backend/dist/main.js"]
