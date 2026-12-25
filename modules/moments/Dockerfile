# Build context: the repo root (deploy/compose.yml sets it), so the kit and ui are installed by file path.
FROM node:22.23-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /repo
COPY packages/kit-ts/package.json packages/kit-ts/package-lock.json packages/kit-ts/
RUN cd packages/kit-ts && npm ci --ignore-scripts
COPY packages/kit-ts/ packages/kit-ts/
RUN cd packages/kit-ts && npm run build
COPY packages/ui/package.json packages/ui/package-lock.json packages/ui/
RUN cd packages/ui && npm ci --ignore-scripts
COPY packages/ui/ packages/ui/
RUN cd packages/ui && npm run build
# npm ci in moments runs the linked packages' `prepare` (a build), so they keep their dev
# dependencies until moments is built; all are pruned afterwards.
COPY modules/moments/package.json modules/moments/package-lock.json modules/moments/
RUN cd modules/moments && npm ci
COPY modules/moments/ modules/moments/
RUN cd modules/moments && npm run build && npm prune --omit=dev \
 && cd ../../packages/kit-ts && npm prune --omit=dev \
 && cd ../ui && npm prune --omit=dev

FROM node:22.23-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/packages/kit-ts/package.json packages/kit-ts/
COPY --from=build /repo/packages/kit-ts/dist packages/kit-ts/dist
COPY --from=build /repo/packages/kit-ts/node_modules packages/kit-ts/node_modules
COPY --from=build /repo/packages/ui/package.json packages/ui/
COPY --from=build /repo/packages/ui/dist packages/ui/dist
# The pages serve packages/ui's own stylesheet (src/page-kit.ts).
COPY --from=build /repo/packages/ui/ui.css packages/ui/ui.css
COPY --from=build /repo/modules/moments/package.json modules/moments/
COPY --from=build /repo/modules/moments/dist modules/moments/dist
COPY --from=build /repo/modules/moments/migrations modules/moments/migrations
COPY --from=build /repo/modules/moments/static modules/moments/static
COPY --from=build /repo/modules/moments/node_modules modules/moments/node_modules
# The storyboards API validates against the contract itself (src/story/schema.ts).
COPY contracts/moments/storyboard.schema.json contracts/moments/storyboard.schema.json
WORKDIR /repo/modules/moments
USER nobody
EXPOSE 8080
CMD ["node", "dist/main.js"]
