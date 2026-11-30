import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
    /**
     * O padrão do Vitest (5 s por teste) é curto para o e2e, que sobe a
     * aplicação inteira (Prisma, Redis e a fila do BullMQ) antes do primeiro
     * request. Em máquina carregada o teste era interrompido no meio — sem
     * nenhuma asserção quebrada. 30 s dão folga para a máquina lenta sem
     * esconder falha de verdade.
     */
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
