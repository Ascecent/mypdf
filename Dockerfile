FROM node:26.15.1-slim AS build
WORKDIR /app

# Matches the npm version required by "devEngines" in package.json.
RUN npm install -g npm@12.2.3

COPY package.json package-lock.json ./
# Skips the "prepare" script, which only installs git hooks.
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY . .
RUN npm run build

# Precompress files so Caddy can serve them without compressing on each request.
RUN find dist -name .version -delete \
 && find dist -type f -size +1k \( -name '*.js' -o -name '*.mjs' -o -name '*.css' \
      -o -name '*.html' -o -name '*.svg' -o -name '*.json' -o -name '*.wasm' \
      -o -name '*.txt' -o -name '*.data' -o -name '*.ttf' -o -name '*.pfb' -o -name '*.bcmap' \) \
      -exec gzip -k -9 {} +

FROM caddy:2.11.9-alpine
ENV PORT=8080
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 8080
