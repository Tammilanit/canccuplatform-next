# Build context: the repo root (deploy/compose.yml sets it), so the kit and the tourney core are installed by file path.
FROM node:22.23-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /repo
COPY packages/kit-ts/package.json packages/kit-ts/package-lock.json packages/kit-ts/
RUN cd packages/kit-ts && npm ci --ignore-scripts
COPY packages/kit-ts/ packages/kit-ts/
RUN cd packages/kit-ts && npm run build
COPY packages/tourney-core/package.json packages/tourney-core/package-lock.json packages/tourney-core/
RUN cd packages/tourney-core && npm ci --ignore-scripts
COPY packages/tourney-core/ packages/tourney-core/
RUN cd packages/tourney-core && npm run build
# npm ci in matches runs the linked packages' `prepare` (a build), so they keep their dev
# dependencies until matches is built; all are pruned afterwards.
COPY modules/matches/package.json modules/matches/package-lock.json modules/matches/
RUN cd modules/matches && npm ci
COPY modules/matches/ modules/matches/
RUN cd modules/matches && npm run build && npm prune --omit=dev \
 && cd ../../packages/kit-ts && npm prune --omit=dev \
 && cd ../tourney-core && npm prune --omit=dev

FROM node:22.23-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/packages/kit-ts/package.json packages/kit-ts/
COPY --from=build /repo/packages/kit-ts/dist packages/kit-ts/dist
COPY --from=build /repo/packages/kit-ts/node_modules packages/kit-ts/node_modules
COPY --from=build /repo/packages/tourney-core/package.json packages/tourney-core/
COPY --from=build /repo/packages/tourney-core/dist packages/tourney-core/dist
COPY --from=build /repo/modules/matches/package.json modules/matches/
COPY --from=build /repo/modules/matches/dist modules/matches/dist
COPY --from=build /repo/modules/matches/migrations modules/matches/migrations
COPY --from=build /repo/modules/matches/node_modules modules/matches/node_modules
WORKDIR /repo/modules/matches
USER nobody
EXPOSE 8080
CMD ["node", "dist/main.js"]
