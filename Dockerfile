# Stage 1: Build Vite React frontend
FROM node:22-slim AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# Stage 2: Production runtime (Node 22 with built-in node:sqlite)
FROM node:22-slim
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV TZ=Asia/Taipei
ENV DB_PATH=/app/data/radar.db

COPY package*.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data

EXPOSE 3001

CMD ["node", "server/index.js"]
