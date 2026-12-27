# Build context: the repo root (deploy/compose.yml sets it), so the kit and ui are installed by file path.
FROM node:26.15-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /repo
COPY packages/kit-ts/package.json packages/kit-ts/package-lock.json packages/kit-ts/
RUN cd packages/kit-ts && npm ci --ignore-scripts
COPY packages/kit-ts/ packages/kit-ts/
RUN cd packages/kit-ts && npm run build
COPY packages/ui/package.json packages/ui/package-lock.json packages/ui/
RUN cd packages/ui && npm ci --ignore-scripts
COPY packages/ui/ packages/ui/
RUN cd packages/ui && npm run build
# npm ci in games runs the linked packages' `prepare` (a build), so they keep their dev
# dependencies until games is built; all are pruned afterwards.
COPY modules/games/package.json modules/games/package-lock.json modules/games/
RUN cd modules/games && npm ci
COPY modules/games/ modules/games/
RUN cd modules/games && npm run build && npm prune --omit=dev \
 && cd ../../packages/kit-ts && npm prune --omit=dev \
 && cd ../ui && npm prune --omit=dev

FROM node:26.15-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ENV NODE_ENV=production
# No npm, npx or corepack where the module runs: it starts with `node`, and the image scan's
# high holes were in npm's own packages (#1665; .github/scripts/node-images.test.mjs).
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /repo
COPY --from=build /repo/packages/kit-ts/package.json packages/kit-ts/
COPY --from=build /repo/packages/kit-ts/dist packages/kit-ts/dist
COPY --from=build /repo/packages/kit-ts/node_modules packages/kit-ts/node_modules
COPY --from=build /repo/packages/ui/package.json packages/ui/
COPY --from=build /repo/packages/ui/dist packages/ui/dist
# The Games pages serve packages/ui's own stylesheet (src/pages/kit.ts).
COPY --from=build /repo/packages/ui/ui.css packages/ui/ui.css
COPY --from=build /repo/modules/games/package.json modules/games/
COPY --from=build /repo/modules/games/dist modules/games/dist
COPY --from=build /repo/modules/games/migrations modules/games/migrations
COPY --from=build /repo/modules/games/static modules/games/static
COPY --from=build /repo/modules/games/node_modules modules/games/node_modules
# The demo event's stand-in for Discord's list, read only where LANSTAGE_GAMES_LIST_FILE names it (CI).
COPY events/demo/games-list.json /repo/events/demo/games-list.json
COPY events/demo/games-art /repo/events/demo/games-art
WORKDIR /repo/modules/games
USER nobody
EXPOSE 8080
CMD ["node", "dist/main.js"]
