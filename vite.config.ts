import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join, relative } from 'path';

/** Writes the list of built files into dist/sw.js so the service worker can save all of them for offline use. */
function precacheList(): Plugin {
  let outDir = 'dist';
  return {
    name: 'seedling-precache-list',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else files.push('/' + relative(outDir, p).split('\\').join('/'));
        }
      };
      walk(outDir);
      const list = files.filter((f) => f !== '/sw.js' && f !== '/index.html' && !f.endsWith('.map')).sort();
      list.unshift('/');
      const hash = createHash('sha256');
      for (const f of list) hash.update(f === '/' ? readFileSync(join(outDir, 'index.html')) : f);
      const build = { version: hash.digest('hex').slice(0, 12), files: list };
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8');
      if (!sw.includes('self.__SEEDLING_BUILD__')) throw new Error('sw.js is missing the build placeholder');
      writeFileSync(swPath, sw.replace('self.__SEEDLING_BUILD__', JSON.stringify(build)));
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheList()],
  server: { port: 5173 },
  test: { environment: 'node' },
} as any);
