# Build context: the repo root (deploy/compose.yml sets it), so the kit is installed by file path.
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /repo
COPY packages/kit-py/ packages/kit-py/
COPY modules/bot/ modules/bot/
# The demo's Finals feed, named by LANSTAGE_BOT_FINALS_FEED on a dev stack (finals_feed.py).
COPY events/demo/finals-feed.json /repo/events/demo/finals-feed.json
# pip resolves the relative kit path against the wrong directory in a build; make it absolute.
RUN sed -i 's#file:../../packages/kit-py#file:///repo/packages/kit-py#' modules/bot/pyproject.toml \
 && pip install ./modules/bot
WORKDIR /repo/modules/bot
ENV LANSTAGE_MIGRATIONS_DIR=/repo/modules/bot/migrations
USER nobody
EXPOSE 8080
CMD ["python", "-m", "lanstage_bot.main"]
