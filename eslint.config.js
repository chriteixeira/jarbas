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
  // The TUI folders: shared code never imports a screen, and a screen never imports another screen (see AGENTS.md, module map).
  ...[
    { files: ["src/tui/{components,hooks,lib}/**/*.{ts,tsx}"], group: ["**/screens/**"] },
    { files: ["src/tui/screens/home/**/*.{ts,tsx}"], group: ["../setup/**", "../sessions/**", "../areas/**", "../agent/**"] },
    { files: ["src/tui/screens/setup/**/*.{ts,tsx}"], group: ["../home/**", "../sessions/**", "../areas/**", "../agent/**"] },
    { files: ["src/tui/screens/sessions/**/*.{ts,tsx}"], group: ["../home/**", "../setup/**", "../areas/**", "../agent/**"] },
    { files: ["src/tui/screens/agent/**/*.{ts,tsx}"], group: ["../home/**", "../setup/**", "../sessions/**", "../areas/**"] },
    { files: ["src/tui/screens/areas/*.{ts,tsx}"], group: ["../home/**", "../setup/**", "../sessions/**", "../agent/**", "./mcp/**", "./skills/**", "./restore/**", "./create/**"] },
    { files: ["src/tui/screens/areas/mcp/**/*.{ts,tsx}"], group: ["../../home/**", "../../setup/**", "../../sessions/**", "../../agent/**", "../skills/**", "../restore/**", "../create/**"] },
    { files: ["src/tui/screens/areas/skills/**/*.{ts,tsx}"], group: ["../../home/**", "../../setup/**", "../../sessions/**", "../../agent/**", "../mcp/**", "../restore/**", "../create/**"] },
    { files: ["src/tui/screens/areas/restore/**/*.{ts,tsx}"], group: ["../../home/**", "../../setup/**", "../../sessions/**", "../../agent/**", "../mcp/**", "../skills/**", "../create/**"] },
    { files: ["src/tui/screens/areas/create/**/*.{ts,tsx}"], group: ["../../home/**", "../../setup/**", "../../sessions/**", "../../agent/**", "../mcp/**", "../skills/**", "../restore/**"] },
  ].map(({ files, group }) => ({
    files,
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group, message: "This TUI folder may not import from that folder. Move shared code to components, hooks, or lib." }] }],
    },
  })),
  {
    files: ["src/**/*.test.{ts,tsx}", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
