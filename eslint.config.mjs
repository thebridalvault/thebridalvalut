import next from 'eslint-config-next';

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', 'e2e/.report/**', 'e2e/.results/**', 'e2e/.auth/**', '.data/**'] },
  ...next,
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}'],
    ignores: ['src/app/api/**'],
    rules: {
      // Client code must never pull in Mongoose or server modules (CLAUDE.md, api-contract §1.3).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@/models', '@/models/*'], message: 'Use z.infer types from src/validators instead.' },
            { group: ['@/server', '@/server/*'], message: 'Server-only code: call it from a route handler, page.tsx or layout.tsx, never from client code.' },
          ],
        },
      ],
      // Colours come from tokens only. Hex literals belong in src/styles/tokens.css.
      'no-restricted-syntax': ['error', { selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]', message: 'No raw hex. Use a semantic Tailwind colour from tailwind.config.ts.' }],
    },
  },
  {
    // Server components (page/layout/route) may call src/server (requirePageAuth); client code may not.
    files: ['src/app/**/{page,layout,route}.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@/models', '@/models/*'], message: 'Go through src/server, not the models.' }] }] },
  },
  {
    // B8: server code logs through src/server/log.ts (JSON, request id, scrubbed), never console (monitoring.md);
    // and nothing writes around the append-only models with the raw driver (bv_app can't either, database-hardening.md §3).
    files: ['src/server/**/*.ts', 'src/app/api/**/*.ts', 'src/auth.ts', 'src/proxy.ts'],
    ignores: ['src/server/**/*.server-test.ts', 'src/server/test/**', 'src/server/log.ts', 'src/app/api/dev/**'],
    rules: {
      'no-console': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name=/^(update|delete|replace|findOneAnd|bulkWrite|drop)/][callee.object.property.name='collection'][callee.object.object.name=/^(AuditLog|Payment|Receipt|ReturnRecord)$/]",
          message: 'Append-only collection: insert and read only.',
        },
      ],
    },
  },
  {
    // Shared libraries, validators, services and stores run in the browser too.
    files: ['src/lib/**/*.{ts,tsx}', 'src/validators/**/*.ts', 'src/services/**/*.ts', 'src/stores/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@/models', '@/models/*', '@/server', '@/server/*'], message: 'Shared code must stay free of server modules (D-234).' }] },
      ],
    },
  },
];

export default config;
