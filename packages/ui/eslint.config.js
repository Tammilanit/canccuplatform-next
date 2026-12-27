import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "eslint.config.js"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  // The organiser pages' undo script (#1603) and find script (#1605) are plain browser scripts,
  // served as they are.
  {
    files: ["undo.js", "find.js"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      sourceType: "script",
      parserOptions: { projectService: false, project: false },
      globals: Object.fromEntries(
        ["window", "document", "history", "location", "fetch", "FormData", "URL", "URLSearchParams"]
          .concat([
            "setInterval",
            "clearInterval",
            "setTimeout",
            "clearTimeout",
            "encodeURIComponent",
            "Element",
            "WeakSet",
            "sessionStorage",
            "DOMParser",
          ])
          .map((name) => [name, "readonly"]),
      ),
    },
  },
);
