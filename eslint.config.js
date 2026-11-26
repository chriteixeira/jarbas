import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/"],
  },
  ...tseslint.configs.recommended,
  // Only the TUI is React. Elsewhere the rule misreads ordinary functions named `use`.
  { ...reactHooks.configs.flat.recommended, files: ["src/tui/**/*.{ts,tsx}"] },
  {
    files: ["src/**/*.{ts,tsx}", "bin/**/*.ts", "test/**/*.ts"],
    rules: {
      "no-console": "error",
    },
  },
  {
    files: ["src/cli/**/*.ts", "bin/**/*.ts"],
    rules: {
      "no-console": "off",
    },
  },
  {
    files: ["src/**/*.test.{ts,tsx}", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
