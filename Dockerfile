
# Stage 1: Build dependencies
FROM node:22-alpine AS builder

WORKDIR /app

RUN apk add --no-cache openssl \
    && npm install --global npm@12.2.3 \
    && npm cache clean --force

# Copy dependency files
COPY package*.json ./
COPY prisma ./prisma

# Install dependencies
RUN npm ci

# Copy application source
COPY . .

# Generate Prisma Client
RUN npx prisma generate

# Remove development dependencies
RUN npm prune --omit=dev


# Stage 2: Production runtime
FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache openssl \
    && apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm \
    /usr/local/lib/node_modules/corepack \
    /opt/yarn-v1.22.22

ENV NODE_ENV=production
ENV PORT=4000

# Copy production dependencies and Prisma Client
COPY --from=builder --chown=node:node /app/node_modules ./node_modules

# Copy application files
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/index.js ./index.js
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/package*.json ./

# Run as non-root user
USER node

# Backend application port
EXPOSE 4000

# Start Node.js backend
CMD ["node", "index.js"]
