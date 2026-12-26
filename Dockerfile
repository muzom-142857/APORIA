FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /srv/aporia
RUN npm install --global pnpm@10.34.7
COPY . .
RUN pnpm install --frozen-lockfile --store-dir /pnpm-store --ignore-scripts && pnpm web:build
RUN CI=true pnpm --filter @aporia/server... install --prod --offline --frozen-lockfile --store-dir /pnpm-store --ignore-scripts

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /srv/aporia
ENV NODE_ENV=production
COPY --from=build /srv/aporia/apps/server ./apps/server
COPY --from=build /srv/aporia/apps/web/dist ./apps/web/dist
COPY --from=build /srv/aporia/packages ./packages
COPY --from=build /srv/aporia/node_modules ./node_modules
USER node
EXPOSE 3000
CMD ["node","apps/server/src/main.ts"]
