import { defineConfig } from 'vite';

/** Servidor de produção num arquivo só, com as dependências embutidas: a imagem não leva `node_modules`. */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'server/index.ts',
    outDir: 'dist-server',
    target: 'node22',
  },
});
