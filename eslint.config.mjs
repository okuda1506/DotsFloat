import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'release/**'] },
  js.configs.recommended,
  ...ts.configs.recommended.map((config) => ({ ...config, files: ['src/**/*.ts'] })),
  { languageOptions: { globals: globals.node } },
];
