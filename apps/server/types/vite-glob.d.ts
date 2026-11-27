// Vite's import.meta.glob, used by test/budgets/coverage.test.ts (the Workers runtime has no fs).
interface ImportMeta {
  glob<T = unknown>(
    pattern: string,
    options: { query?: string; import?: string; eager: true },
  ): Record<string, T>;
}
