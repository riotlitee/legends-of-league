import js from "@eslint/js";
import astro from "eslint-plugin-astro";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.astro/**",
      "**/node_modules/**",
      "packages/schema/src/generated.ts",
      "ingest/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...astro.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    // Tests assert on known fixtures, where `!` is clearer than defensive checks.
    files: ["**/test/**", "**/e2e/**", "**/*.test.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    // The engine is pure: no clock, I/O, console or host globals, and only the seeded Rng.
    files: ["packages/sim/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "Use the seeded Rng so simulations are reproducible.",
        },
        {
          object: "Date",
          property: "now",
          message: "The engine has no clock; take the time as an input.",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Date']",
          message: "The engine has no clock; parse stored dates with Date.parse.",
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["window", "document", "globalThis", "process", "fetch", "localStorage"].map((name) => ({
          name,
          message: "The engine runs in any host, with no I/O.",
        })),
      ],
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*", "fs", "path"], message: "The engine has no I/O." }] },
      ],
    },
  },
  {
    files: ["packages/sim/src/**"],
    rules: { "no-console": "error" },
  },
);
