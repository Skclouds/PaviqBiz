import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // Components must go through services/api-client, never raw fetch().
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "Use the api client in services/api-client.ts instead." },
      ],
    },
  },
  {
    // The service worker (public/sw.js) runs outside the app and has to use fetch itself.
    files: ["services/api-client.ts", "public/sw.js", "**/*.test.ts", "**/*.test.tsx"],
    rules: { "no-restricted-globals": "off" },
  },
  // Formatting is Prettier's job; this must stay last.
  prettier,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
