import { FlatCompat } from "@eslint/eslintrc";
import { fileURLToPath } from "node:url";
import path from "node:path";
import prettier from "eslint-config-prettier";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      ".pnpm-store/**",
      "coverage/**",
      "next-env.d.ts",
      "prisma/migrations/**",
      "public/**",
      "app/**/page (*).tsx",
      "app/**/layout (*).tsx",
      "app/**/loading (*).tsx",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  prettier,
  {
    rules: {
      // Product code is strict TypeScript; keep `any` visible for review.
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];

export default eslintConfig;
