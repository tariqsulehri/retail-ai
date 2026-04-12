FROM node:20-alpine

WORKDIR /app

# Install curl for healthcheck
RUN apk add --no-cache curl

# Install dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Copy source
COPY . .

# Generate Prisma client
RUN npx prisma generate

EXPOSE 3001

# Push schema + run migrations + start server
CMD sh -c "npx prisma db push --accept-data-loss && node src/db/runMigrations.js && node src/server.js"
