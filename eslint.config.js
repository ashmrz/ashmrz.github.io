import eslint from "@eslint/js";
import globals from "globals";

const sharedRules = {
    eqeqeq: ["error", "always"],
    "no-duplicate-imports": "error",
    "no-useless-return": "error",
    "no-var": "error",
    "object-shorthand": "error",
    "prefer-const": "error",
    "prefer-template": "error"
};

export default [
    {
        ignores: [
            "cv/**",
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
        },
        rules: sharedRules
    },
    {
        files: ["scripts/**/*.mjs", "*.config.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: globals.node
        },
        rules: sharedRules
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
        },
        rules: sharedRules
    }
];
