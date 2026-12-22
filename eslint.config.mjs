import tsParser from "@typescript-eslint/parser";
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist/**", "examples/*/vendor/**", "coverage/**", "test-results/**", "playwright-report/**"] },
  js.configs.recommended,
  {
    files: ["cli/**/*.ts"],
    languageOptions: { parser: tsParser },
    // Strict tsc handles declarations and unused TypeScript symbols.
    rules: { "no-undef": "off", "no-unused-vars": "off", "prefer-const": "error", eqeqeq: "error" },
  },
  {
    files: ["**/*.{js,mjs}"],
    rules: {
      "prefer-const": "error",
      eqeqeq: "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  { files: ["**/*.mjs"], languageOptions: { globals: globals.node } },
  {
    files: ["examples/**/*.js", "templates/**/*.js", "cli/site/*.js"],
    languageOptions: { globals: globals.browser },
  },
  // Playwright serializes evaluation callbacks into the game frame.
  { files: ["tests/browser/*.mjs"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
