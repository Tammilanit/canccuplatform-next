# Build context: the repo root (deploy/compose.yml sets it), so the kit, the tourney core and ui are installed by file path.
FROM node:26.15-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /repo
COPY packages/kit-ts/package.json packages/kit-ts/package-lock.json packages/kit-ts/
RUN cd packages/kit-ts && npm ci --ignore-scripts
COPY packages/kit-ts/ packages/kit-ts/
RUN cd packages/kit-ts && npm run build
COPY packages/tourney-core/package.json packages/tourney-core/package-lock.json packages/tourney-core/
RUN cd packages/tourney-core && npm ci --ignore-scripts
COPY packages/tourney-core/ packages/tourney-core/
RUN cd packages/tourney-core && npm run build
COPY packages/ui/package.json packages/ui/package-lock.json packages/ui/
RUN cd packages/ui && npm ci --ignore-scripts
COPY packages/ui/ packages/ui/
RUN cd packages/ui && npm run build
# npm ci in tournament runs the linked packages' `prepare` (a build), so they keep their dev
# dependencies until tournament is built; all are pruned afterwards.
COPY modules/tournament/package.json modules/tournament/package-lock.json modules/tournament/
RUN cd modules/tournament && npm ci
COPY modules/tournament/ modules/tournament/
RUN cd modules/tournament && npm run build && npm prune --omit=dev \
 && cd ../../packages/kit-ts && npm prune --omit=dev \
 && cd ../tourney-core && npm prune --omit=dev \
 && cd ../ui && npm prune --omit=dev

FROM node:26.15-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ENV NODE_ENV=production
# No npm, npx or corepack where the module runs: it starts with `node`, and the image scan's
# high holes were in npm's own packages (#1665; .github/scripts/node-images.test.mjs).
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# ffmpeg makes the people's clips playable on the screens (src/footage-codec.ts, D30 C); a font
# lets the dev test run's drawn score screens show their text (src/sim-shot.ts).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY --from=build /repo/packages/kit-ts/package.json packages/kit-ts/
COPY --from=build /repo/packages/kit-ts/dist packages/kit-ts/dist
COPY --from=build /repo/packages/kit-ts/node_modules packages/kit-ts/node_modules
COPY --from=build /repo/packages/tourney-core/package.json packages/tourney-core/
COPY --from=build /repo/packages/tourney-core/dist packages/tourney-core/dist
COPY --from=build /repo/packages/ui/package.json packages/ui/
COPY --from=build /repo/packages/ui/dist packages/ui/dist
# The pages serve packages/ui's own stylesheet (src/pages/kit.ts).
COPY --from=build /repo/packages/ui/ui.css packages/ui/ui.css
COPY --from=build /repo/modules/tournament/package.json modules/tournament/
COPY --from=build /repo/modules/tournament/dist modules/tournament/dist
COPY --from=build /repo/modules/tournament/migrations modules/tournament/migrations
COPY --from=build /repo/modules/tournament/static modules/tournament/static
COPY --from=build /repo/modules/tournament/node_modules modules/tournament/node_modules
# The dev server's demo cup (src/dev-seed.ts).
COPY events/demo/tournament.yaml events/demo/tournament.yaml
WORKDIR /repo/modules/tournament
USER nobody
EXPOSE 8080
CMD ["node", "dist/main.js"]
