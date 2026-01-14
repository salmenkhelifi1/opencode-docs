# opencode-docs MCP Server Docker Image
# 
# Build:
#   docker build -t opencode-docs .
#
# Run:
#   docker run -it --rm -v ~/.config/opencode/docs:/root/.config/opencode/docs opencode-docs

FROM node:20-alpine

WORKDIR /app

# Install dependencies
COPY package.json package-lock.json* ./
RUN npm install --production=false

# Copy source and build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Remove dev dependencies
RUN npm prune --production

# Set executable
RUN chmod +x dist/index.js

# Create docs directory
RUN mkdir -p /root/.config/opencode/docs

# Set environment
ENV NODE_ENV=production

# Entry point
ENTRYPOINT ["node", "dist/index.js"]
