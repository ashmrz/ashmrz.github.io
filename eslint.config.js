import eslint from "@eslint/js";
import globals from "globals";

export default [
    {
        ignores: [
            "dist/**",
            "node_modules/**",
            "playwright-report/**",
            "public/**",
            "source-media/**",
            "test-results/**"
        ]
    },
    eslint.configs.recommended,
    {
        files: ["js/**/*.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: globals.browser
        }
    },
    {
        files: ["scripts/**/*.mjs", "*.config.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: globals.node
        }
    },
    {
        files: ["tests/**/*.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: {
                ...globals.node,
                ...globals.browser
            }
        }
    }
];
