// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import js from "@eslint/js";
import { fixupConfigRules } from "@eslint/compat";
import tseslint from "typescript-eslint";
import react from "eslint-plugin-react";
import stylistic from "@stylistic/eslint-plugin";
import globals from "globals";

export default tseslint.config(
  {
    ignores: ["web-build/", "e2e/node_modules/", "e2e/*.png", "ios/", "dist/", ".expo/"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // eslint-plugin-react 7.37 still calls context.getFilename() and other methods that ESLint 10
  // removed (jsx-eslint/eslint-plugin-react#4022): fixupConfigRules adds them back. Drop it (and
  // the "overrides" entry of package.json) once a release supports ESLint 10.
  ...fixupConfigRules([react.configs.flat.recommended, react.configs.flat["jsx-runtime"]]),
  {
    settings: {
      react: {
        version: "detect",
      },
    },
  },
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    plugins: {
      "@stylistic": stylistic,
    },
    rules: {
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-use-before-define": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-unsafe-function-type": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      // Images and other assets are loaded with require() in React Native
      "@typescript-eslint/no-require-imports": "off",
      // The index files of these packages pull in every icon set or font weight, which the web build
      // then copies (several MB the app never loads). And native modules that quietly fall back to
      // something else in the browser, which is all this app runs in.
      "no-restricted-imports": ["error", {
        "paths": [
          { "name": "@react-native-async-storage/async-storage", "message": "In a browser it's localStorage: use src/storage.ts (IndexedDB)" },
          { "name": "@expo/vector-icons", "message": "Import the icon set's own file, e.g. @expo/vector-icons/MaterialCommunityIcons" },
          { "name": "@expo-google-fonts/inter", "message": "Import each weight's own file, e.g. @expo-google-fonts/inter/400Regular" },
        ],
      }],
      "@stylistic/member-delimiter-style": ["error", {
        "multiline": {
          "delimiter": "semi",
          "requireLast": true,
        },
        "singleline": {
          "delimiter": "comma",
          "requireLast": false,
        },
      }],
      "@typescript-eslint/no-unused-vars": ["warn", {
        "vars": "all",
        "args": "all",
        "ignoreRestSiblings": true,
        "argsIgnorePattern": "^_",
        "caughtErrors": "none",
      }],

      "react/display-name": "off",
      "react/prop-types": "off",
      "react/no-unescaped-entities": "off",
      "@stylistic/jsx-tag-spacing": ["error", {
        "closingSlash": "never",
        "beforeSelfClosing": "always",
        "afterOpening": "never",
        "beforeClosing": "never",
      }],
      "react/jsx-boolean-value": ["error", "never"],
      "@stylistic/jsx-curly-spacing": ["error", { "when": "never", "children": true }],
      "@stylistic/jsx-equals-spacing": ["error", "never"],
      "@stylistic/jsx-indent-props": ["error", 2],
      "react/jsx-curly-brace-presence": ["error", "never"],
      "react/jsx-key": ["error", { "checkFragmentShorthand": true }],
      "react/void-dom-elements-no-children": ["error"],
      "react/no-unknown-property": ["error"],

      "@stylistic/quotes": ["error", "double", { "allowTemplateLiterals": "always", "avoidEscape": true }],
      "@stylistic/semi": ["error", "always", { "omitLastInOneLineBlock": true }],
      "@stylistic/comma-dangle": ["error", {
        "arrays": "always-multiline",
        "objects": "always-multiline",
        "imports": "always-multiline",
        "exports": "always-multiline",
        "functions": "never",
        "enums": "always-multiline",
        "tuples": "always-multiline",
        "generics": "ignore",
      }],
      "@stylistic/comma-spacing": ["error"],
      "eqeqeq": ["error", "smart"],
      "@stylistic/indent": ["error", 2, {
        "SwitchCase": 1,
      }],
      "@stylistic/no-multi-spaces": "error",
      "@stylistic/object-curly-spacing": ["error", "always"],
      "@stylistic/arrow-parens": "error",
      "@stylistic/arrow-spacing": "error",
      "@stylistic/key-spacing": "error",
      "@stylistic/keyword-spacing": "error",
      "@stylistic/function-call-spacing": ["error"],
      "@stylistic/space-before-function-paren": ["error", {
        "anonymous": "always",
        "named": "never",
        "asyncArrow": "always",
      }],
      "@stylistic/space-in-parens": ["error", "never"],
      "@stylistic/space-before-blocks": "error",
      "curly": ["error", "all"],
      "@stylistic/space-infix-ops": "error",
      "consistent-return": "error",
      "@stylistic/jsx-quotes": ["error"],
      "@stylistic/array-bracket-spacing": "error",
      "@stylistic/brace-style": [
        "error",
        "1tbs",
        { allowSingleLine: true },
      ],
      "no-useless-constructor": "off",
      "@typescript-eslint/no-useless-constructor": "warn",
    },
  },
  // The browser tests (Node.js scripts, and functions they run in the page), so an edit that breaks
  // one is caught before e2e CI
  {
    files: ["e2e/**/*.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);
