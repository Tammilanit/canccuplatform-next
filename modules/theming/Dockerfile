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
# npm ci in theming runs the linked packages' `prepare` (a build), so they keep their dev
# dependencies until theming is built; all are pruned afterwards.
COPY modules/theming/package.json modules/theming/package-lock.json modules/theming/
RUN cd modules/theming && npm ci
COPY modules/theming/ modules/theming/
RUN cd modules/theming && npm run build && npm prune --omit=dev \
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
# The Studio pages serve packages/ui's own stylesheet (src/studio.ts).
COPY --from=build /repo/packages/ui/ui.css packages/ui/ui.css
COPY --from=build /repo/modules/theming/package.json modules/theming/
COPY --from=build /repo/modules/theming/dist modules/theming/dist
COPY --from=build /repo/modules/theming/migrations modules/theming/migrations
COPY --from=build /repo/modules/theming/static modules/theming/static
# The platform's font pairs (src/font-pairs.ts), read from ../fonts/ beside dist/.
COPY --from=build /repo/modules/theming/fonts modules/theming/fonts
COPY --from=build /repo/modules/theming/node_modules modules/theming/node_modules
# The manifest schema, read from the contract itself (src/schema.ts) at the same relative place.
COPY contracts/theme.schema.json contracts/theme.schema.json
# The Studio's starting points (plan issue-185 D7), zipped on request from the same relative place.
COPY events/demo/themes events/demo/themes
WORKDIR /repo/modules/theming
# nobody (65534), as every module that mounts the files volume: files-init gives it to that user.
USER nobody
EXPOSE 8080
CMD ["node", "dist/main.js"]
