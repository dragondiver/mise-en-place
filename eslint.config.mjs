import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Allow a leading underscore to mark a destructured binding as
      // intentionally unused (e.g. `const { foo: _foo, ...rest } = x`).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Visible text belongs in messages/de.json and messages/en.json. Pure
    // punctuation and symbols between tags need no translation.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["**/__tests__/**"],
    rules: {
      "react/jsx-no-literals": [
        "error",
        {
          noStrings: false,
          ignoreProps: true,
          allowedStrings: [
            // punctuation and symbols
            "·", "×", "−", "–", "—", "…", "...", "~", "*", "?", "+", "/", ":", ".", "•", "←", "→", "✕", "↺", "▲", "▼", "⭐",
            // units that read the same in German and English
            "g", "kcal",
            // brand name and its logo letter
            "Mise en Place", "M",
          ],
        },
      ],
      // jsx-no-literals ignores props, but screen readers read aria-label aloud.
      // Catches plain strings only, not template literals or ternaries.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "JSXAttribute[name.name='aria-label'] > Literal, JSXAttribute[name.name='aria-label'] > JSXExpressionContainer > Literal",
          message: "aria-label is read aloud: take the text from messages/*.json.",
        },
      ],
    },
  },
  {
    // Playwright test files, not React code: their `use()` fixture callback
    // collides by name with the React hook the react-hooks rules look for.
    files: ["e2e/**"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Agent worktrees hold snapshots of the source tree. Linting them reports
    // hundreds of findings for code that is not part of this checkout.
    ".claude/**",
  ]),
]);

export default eslintConfig;
