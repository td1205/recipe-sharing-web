import js from '@eslint/js';
import globals from 'globals';

export default [
  // 1. Bỏ qua toàn bộ thư mục phụ trợ, Python venv, frontend riêng, coverage và code tự sinh
  {
    ignores: [
      '.local/**',
      '.venv/**',
      'frontend/**',
      'uploads/**',
      'node_modules/**',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  // 2. Cấu hình chuẩn CommonJS + Node.js cho backend
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // Cho phép đặt tên biến/lỗi bắt đầu bằng dấu '_' (như _ignored) khi cố tình bỏ qua
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  // 3. Các file test Playwright có chạy code trong trình duyệt (page.evaluate)
  {
    files: ['tests/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
];
