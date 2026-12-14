FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=2016 \
    DATA_DIR=/data

WORKDIR /app/backend

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/assets ./assets
COPY front /app/front
COPY --chown=node:node admin/ruoyi-ui/dist /app/admin/ruoyi-ui/dist
RUN mkdir -p /data && chown -R node:node /app /data

USER node
EXPOSE 2016
CMD ["npm", "start"]
