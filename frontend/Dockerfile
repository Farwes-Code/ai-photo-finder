FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
COPY workers/package.json ./workers/

RUN npm install --workspace=packages/shared --workspace=frontend

COPY packages/shared ./packages/shared
COPY frontend ./frontend

ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

RUN npm run build:shared && npm run build:frontend

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/frontend ./frontend

EXPOSE 3000

CMD ["npm", "--workspace=frontend", "run", "start"]
