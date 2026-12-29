// Tipos mínimos del «vitest» que tests/talento.test.cjs le da a las pruebas traídas de Nexora (no se instala vitest).
declare module 'vitest' {
  type Fn = (...args: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  export const describe: (name: string, fn: () => void) => void;
  export const it: ((name: string, fn: () => void) => void) & { each: (cases: readonly any[]) => (name: string, fn: Fn) => void }; // eslint-disable-line @typescript-eslint/no-explicit-any
  export const expect: ((value: unknown, message?: string) => any) & { stringContaining: (s: string) => any; arrayContaining: (a: unknown[]) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
