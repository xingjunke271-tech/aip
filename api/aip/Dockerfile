FROM node:24-alpine AS build
WORKDIR /workspace
RUN npm install --global pnpm@12.5.1
COPY packages/contracts packages/contracts
COPY api/aip/package.json api/aip/pnpm-lock.yaml api/aip/pnpm-workspace.yaml api/aip/
RUN pnpm --dir api/aip install --frozen-lockfile
COPY api/aip api/aip
RUN pnpm --dir api/aip build && pnpm --dir api/aip prune --prod

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /workspace/api/aip
COPY --from=build /workspace/packages/contracts /workspace/packages/contracts
COPY --from=build /workspace/api/aip/package.json ./package.json
COPY --from=build /workspace/api/aip/node_modules ./node_modules
COPY --from=build /workspace/api/aip/dist ./dist
COPY --from=build /workspace/api/aip/drizzle ./drizzle
USER node
EXPOSE 3000 3001
CMD ["node", "dist/entrypoints/api.js"]
