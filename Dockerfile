# Multi-stage Cloud Run build for AccessPulse (API + static PWA in one container)
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci || npm install

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY fixtures ./fixtures
COPY prompts ./prompts

RUN npm run build -w @accesspulse/shared \
 && npm run build -w @accesspulse/api \
 && npm run build -w @accesspulse/web

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV LOCAL_DATA_DIR=/tmp/accesspulse-db
ENV LOCAL_UPLOADS_DIR=/tmp/accesspulse-uploads
ENV GOOGLE_GENAI_API_VERSION=v1beta

# Install ffmpeg in runner image for evidence frame extraction
RUN apk add --no-cache ffmpeg

COPY package.json package-lock.json* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev || npm install --omit=dev

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY --from=builder /app/fixtures ./fixtures
COPY --from=builder /app/prompts ./prompts
COPY synthetic-dataset ./synthetic-dataset

EXPOSE 8080
CMD ["node", "apps/api/dist/server.js"]
