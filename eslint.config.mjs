import next from 'eslint-config-next';

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts'] },
  ...next,
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}'],
    ignores: ['src/app/api/**'],
    rules: {
      // Client code must never pull in Mongoose (CLAUDE.md).
      'no-restricted-imports': ['error', { patterns: [{ group: ['@/models', '@/models/*'], message: 'Use z.infer types from src/validators instead.' }] }],
      // Colours come from tokens only. Hex literals belong in src/styles/tokens.css.
      'no-restricted-syntax': ['error', { selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]', message: 'No raw hex. Use a semantic Tailwind colour from tailwind.config.ts.' }],
    },
  },
];

export default config;
