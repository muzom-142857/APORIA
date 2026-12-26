import js from "@eslint/js";
import tseslint from "typescript-eslint";
export default tseslint.config({
  files: ["packages/**/*.ts", "apps/**/*.{ts,tsx}", "tests/**/*.ts"],
  extends: [js.configs.recommended, ...tseslint.configs.recommended],
  rules: { "no-eval": "error", "no-new-func": "error" }
});
