import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.expo/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/ios/**',
      '**/android/**',
      'docs/**',
      '**/expo-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.node } },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Hermes (the engine on the phone) only ships Intl.Collator, DateTimeFormat and NumberFormat.
    // Jest runs on Node, which has the full Intl API, so these crash on the device but pass tests.
    // To use one anyway, feature-detect it and keep a fallback (see formatList in src/lib/i18n.ts).
    files: ['apps/mobile/**/*.{ts,tsx}', 'packages/core/**/*.ts'],
    ignores: ['**/__tests__/**', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...[
          'PluralRules',
          'ListFormat',
          'DisplayNames',
          'RelativeTimeFormat',
          'Segmenter',
          'Locale',
          'DurationFormat',
        ].map((property) => ({
          object: 'Intl',
          property,
          message: `Intl.${property} doesn't exist on Hermes (the phone's JS engine) and will crash the app. Feature-detect it with a fallback, as formatList in src/lib/i18n.ts does.`,
        })),
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='formatToParts']",
          message:
            "formatToParts doesn't exist on Hermes for iOS and will crash the app. Use the helpers in packages/core/src/intl.ts (decimalSeparator, groupSeparator, currencyDisplayText, enUsDateTimeParts).",
        },
      ],
    },
  },
  {
    // The one place allowed to feature-detect formatToParts.
    files: ['packages/core/src/intl.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // packages/core must stay pure TypeScript: no React, React Native or Expo imports.
    files: ['packages/core/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react/*',
                'react-native',
                'react-native/*',
                'react-native-*',
                'react-native-*/*',
                '@react-native/*',
                '@react-native-*/*',
                'expo',
                'expo-*',
                'expo-*/*',
                '@expo/*',
              ],
              message:
                'packages/core must be pure TypeScript: no React, React Native or Expo imports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  prettier,
);
