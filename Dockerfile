# LMSPLUS Backend (Node.js 24 ESM)
# Copy nguyên thư mục backend/, shared/ và dữ liệu seed/migrations để không bao giờ
# sót module con mới (vd: backend/personal/, backend/organization/...).

FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    BACKEND_PORT=8000

# 1. Cài dependencies production (pg)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# 2. Copy đầy đủ mã nguồn runtime (không copy lẻ từng thư mục con)
COPY backend ./backend
COPY shared ./shared
COPY database/migrations ./database/migrations
COPY database/lmsplus_elearning_seed.json ./database/lmsplus_elearning_seed.json

# 3. Thư mục ghi log & tệp tải lên (mặc định server_fallback.mjs dùng backend/uploads/resources)
RUN mkdir -p /app/logs /app/uploads /app/backend/uploads/resources \
  && chown -R node:node /app/logs /app/uploads /app/backend/uploads

USER node

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.BACKEND_PORT || 8000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "backend/server_fallback.mjs"]
