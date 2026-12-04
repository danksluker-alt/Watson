import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    // The natural voice (Kokoro) runs in its own utility process: out/main/ttsWorker.js.
    // Watson's MCP server entry for other AI apps (plain Node, no Electron): out/main/mcp.js.
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), ttsWorker: resolve('src/main/tts/worker.ts'), mcp: resolve('src/main/mcp.ts'), planTools: resolve('src/main/planTools.ts') } } },
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    // partner.js runs in a personal agent's web page (main/partnerPanel.ts): only its notifications come to Watson.
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts'), partner: resolve('src/preload/partner.ts') } } },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@shared': resolve('src/shared') } },
    plugins: [react()],
    build: {
      rollupOptions: { input: { index: resolve('src/renderer/index.html') } },
    },
  },
})
