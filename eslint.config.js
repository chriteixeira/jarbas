import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/"],
  },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "bin/**/*.ts", "test/**/*.ts"],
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
    files: ["src/**/*.test.ts", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
