# Build context: the repo root (deploy/compose.yml sets it), so the kit is installed by file path.
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /repo
COPY packages/kit-py/ packages/kit-py/
COPY packages/ui/ui.css packages/ui/ui.css
# The hub's menu: its one file of entries, which the kit reads (lanstage_kit.ui_hub).
COPY packages/ui/src/hub-bar.json packages/ui/src/hub-bar.json
COPY packages/ui/src/i18n/ packages/ui/src/i18n/
COPY modules/notify/ modules/notify/
# pip resolves the relative kit path against the wrong directory in a build; make it absolute.
RUN sed -i 's#file:../../packages/kit-py#file:///repo/packages/kit-py#' modules/notify/pyproject.toml \
 && pip install ./modules/notify
WORKDIR /repo/modules/notify
ENV LANSTAGE_MIGRATIONS_DIR=/repo/modules/notify/migrations LANSTAGE_UI_CSS=/repo/packages/ui/ui.css \
    LANSTAGE_HUB_BAR=/repo/packages/ui/src/hub-bar.json
USER nobody
EXPOSE 8080
CMD ["python", "-m", "lanstage_notify.main"]
