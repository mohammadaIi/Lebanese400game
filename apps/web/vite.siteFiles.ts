/**
 * Files the web address must serve at fixed paths, made at build time:
 * - `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association`
 *   (D52): they let invitation links open the phone app. Made only when the owner's
 *   values are set: APPLE_TEAM_ID, ANDROID_CERT_SHA256 (and APP_ID if it changed).
 * - `/sw.js`: the service worker that shows push notifications in the browser (D53).
 * - `/_headers` (build only): content types and caching on free static hosts (D61).
 * The dev server and `vite preview` serve them too.
 */
import { readFileSync } from 'node:fs';
// a relative path with its extension: Node loads the config as it is (the workspace package's index imports without extensions)
import { appLinkFiles, readAppLinkSettings } from '../../packages/shared/src/appLinks.ts';
import type { Plugin, ViteDevServer } from 'vite';

const SW = new URL('./src/push/sw.js', import.meta.url);

function files(env: Record<string, string | undefined>, warn: (msg: string) => void): Record<string, string> {
  const { settings, problems } = readAppLinkSettings(env);
  for (const p of problems) warn(p);
  return { ...appLinkFiles(settings), 'sw.js': readFileSync(SW, 'utf8') };
}

const HEADERS = `/sw.js
  Cache-Control: no-cache
  Service-Worker-Allowed: /
/.well-known/apple-app-site-association
  Content-Type: application/json
/.well-known/assetlinks.json
  Content-Type: application/json
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

function contentType(name: string): string {
  return name.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/json';
}

export function siteFiles(): Plugin {
  const serve = (server: Pick<ViteDevServer, 'middlewares' | 'config'>) => {
    server.middlewares.use((req, res, next) => {
      const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
      const body = files(process.env, (m) => server.config.logger.warn(m))[name];
      if (body === undefined) return next();
      res.setHeader('content-type', contentType(name));
      // the service worker may control the whole site (it only handles push)
      if (name === 'sw.js') res.setHeader('service-worker-allowed', '/');
      res.end(body);
    });
  };
  return {
    name: 'l400-site-files',
    configureServer: serve,
    configurePreviewServer: serve,
    generateBundle() {
      for (const [fileName, source] of Object.entries(files(process.env, (m) => this.warn(m)))) {
        this.emitFile({ type: 'asset', fileName, source });
      }
      // D61 — headers for free static hosts that read `_headers` (Cloudflare Pages, Netlify)
      this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS });
    },
  };
}
