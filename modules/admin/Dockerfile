# Build context: the repo root (deploy/compose.yml sets it), so the kit is installed by file path.
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /repo
COPY packages/kit-py/ packages/kit-py/
COPY contracts/profile.schema.json contracts/profile.schema.json
COPY packages/ui/ui.css packages/ui/ui.css
COPY packages/ui/undo.js packages/ui/undo.js
COPY packages/ui/find.js packages/ui/find.js
# The demo event's profile and assets, which `python -m lanstage_admin dev-seed` loads on a dev
# server (issue #709); the image of a commit then always seeds that commit's demo profile.
COPY events/demo/profile.yaml events/demo/profile.yaml
COPY events/demo/assets/ events/demo/assets/
# The help page "How do I get a bucket?" draws this file (#949), so the docs and the page agree.
COPY docs/operations/event-bucket.md docs/operations/event-bucket.md
COPY modules/admin/ modules/admin/
# pip resolves the relative kit path against the wrong directory in a build; make it absolute.
RUN sed -i 's#file:../../packages/kit-py#file:///repo/packages/kit-py#' modules/admin/pyproject.toml \
 && pip install ./modules/admin
WORKDIR /repo/modules/admin
ENV LANSTAGE_CONTRACTS_DIR=/repo/contracts LANSTAGE_DECLARATIONS_DIR=/repo/modules/admin/declarations \
    LANSTAGE_MIGRATIONS_DIR=/repo/modules/admin/migrations LANSTAGE_UI_CSS=/repo/packages/ui/ui.css LANSTAGE_UI_UNDO_JS=/repo/packages/ui/undo.js \
    LANSTAGE_UI_FIND_JS=/repo/packages/ui/find.js \
    LANSTAGE_EVENT_BUCKET_HELP=/repo/docs/operations/event-bucket.md
USER nobody
EXPOSE 8080
CMD ["python", "-m", "lanstage_admin.main"]
