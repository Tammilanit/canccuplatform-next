/*
 * Make it yours's saves (plan issue-784 D3–D8, UX audit C2): the brand kit and the text font save as
 * they change, with no Save and no reload, through studio.js's one save in flight (#911), which
 * reads the page again after each. The logo is stored first, so the brand can name it.
 */
"use strict";

(() => {
  const { call, query, draftVersion, Invalid } = window.lanstageStudio;
  const IMAGE_EXTS = { png: "png", jpg: "jpg", jpeg: "jpg", webp: "webp", svg: "svg" };
  /** Every answer goes to the page's one idea of the draft (studio-live.js). */
  const answered = (version) => window.lanstageStudioDraft?.answered(version);
  /** The file itself was refused: sending it again would only be refused again. */
  class Refused extends Error {}
  const refused = (err) =>
    err instanceof Refused || (err?.status >= 400 && err.status < 500 && err.status !== 409);

  /** The logo goes in first, at `images/logo.<ext>`, so the brand can name it. */
  async function uploadLogo(file, version) {
    const ext = IMAGE_EXTS[file.name.split(".").pop().toLowerCase()];
    if (ext === undefined) throw new Refused("The logo must be a PNG, JPEG, WebP or SVG file.");
    const path = `images/logo.${ext}`;
    const q = query({ path, draft_version: version });
    const draft = await call("PUT", `/api/theming/draft/file?${q}`, file);
    const problem = draft.problems.find((p) => p.path === path && p.severity === "error");
    if (problem !== undefined) {
      // The page is not read again, so the next save must name the version this one left: the
      // upload's at once, so a DELETE that fails never leaves it unknown (#1258).
      answered(draft.draft_version);
      // Take the refused file out again, or its error would block Publish with no page to remove it.
      const back = query({ path, draft_version: draft.draft_version });
      const after = await call("DELETE", `/api/theming/draft/file?${back}`);
      answered(after.draft_version);
      throw new Refused(`${path}: ${problem.message}`);
    }
    return { path, version: draft.draft_version };
  }

  /** The brand: its colours, logo, icon, Discord colour and the form's choices (studio-form.js). */
  async function saveBrand(form) {
    if (!form.reportValidity()) throw new Invalid("A colour is a # and six or eight hex digits.");
    const f = form.elements;
    let version = draftVersion();
    let logo = f.namedItem("logo")?.value;
    const fileInput = f.namedItem("logo_file");
    const file = fileInput.files[0];
    if (file !== undefined) {
      try {
        ({ path: logo, version } = await uploadLogo(file, version));
      } catch (err) {
        // A refused file goes, or every later change would send it again (the page no longer
        // reloads); one that got no good answer (network, 5xx) stays picked: the form is still
        // unsaved, and the next save sends it (#972).
        if (refused(err)) fileInput.value = "";
        throw err;
      }
      // Stored: a save behind this one names it instead of uploading it again.
      fileInput.value = "";
      keepLogo(form, logo);
      answered(version);
    }
    const icon = f.namedItem("icon")?.value;
    const embed = f.namedItem("embed_color").value.trim();
    const choices = window.lanstageStudioChoices?.(form) ?? {};
    const saved = await call("PUT", "/api/theming/draft/brand", {
      draft_version: version,
      primary: f.namedItem("primary").value,
      accent: f.namedItem("accent").value,
      scheme: form.querySelector('input[name="scheme"]:checked')?.value ?? "dark",
      ...(logo ? { logo } : {}),
      ...(icon ? { icon } : {}),
      ...(embed ? { embed_color: embed } : {}),
      ...choices,
    });
    // A save queued behind this one sends the version this one made.
    answered(saved.draft.draft_version);
  }

  /** The text font: a family the theme holds, or none for the system font. */
  async function saveFont(form) {
    const family = form.elements.namedItem("body").value;
    const saved = await call("PATCH", "/api/theming/draft/tokens", {
      draft_version: draftVersion(),
      tokens: { fonts: { body: family || null } },
    });
    answered(saved.draft_version);
  }

  function keepLogo(form, path) {
    let field = form.elements.namedItem("logo");
    if (field === null) {
      field = Object.assign(document.createElement("input"), { type: "hidden", name: "logo" });
      form.prepend(field);
    }
    field.value = path;
  }

  for (const save of [saveBrand, saveFont]) Object.assign(save, { autosave: true, live: true });
  // studio-advanced.js sets the registry before this script runs, studio-mine.js adds to it after.
  window.lanstageStudioActions = {
    ...window.lanstageStudioActions,
    brand: saveBrand,
    font: saveFont,
  };
})();
