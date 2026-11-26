FROM node:22-slim

WORKDIR /app

# Install workspace dependencies (including devDependencies needed for tsc & vite build)
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci

# Copy application source and compile server + web bundles
COPY server ./server
COPY web ./web
RUN npm run build

# Prepare writable persistent SQLite directory for Northflank volume mounts
RUN mkdir -p /app/data && chown -R node:node /app/data && chmod 777 /app/data

ENV NODE_ENV=production
ENV PORT=3001
ENV SQLITE_DB_PATH=/app/data/pitchit.db

EXPOSE 3001

CMD ["npm", "start"]
