import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { apiApp } from './app.js';

const app = new Hono();

// Baseline security headers for public deployment
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'SAMEORIGIN');
});

// Gzip/deflate compression for HTML/JS/CSS/JSON/SVG (skip binary/Range media proxy streams)
const compressMw = compress();
app.use('*', async (c, next) => {
  const p = c.req.path;
  if (p.startsWith('/api/proxy/')) {
    return next();
  }
  return compressMw(c, next);
});

app.route('/', apiApp);

const distDir = path.resolve(process.cwd(), 'dist');

// A browser tab loaded before a new deployment still references the previous
// hashed lazy chunks. If one of those .js files is requested from the new
// deployment, reply with a tiny module that refreshes the tab once (guarded)
// instead of the SPA index.html. This lets stale tabs recover even when their
// own JS predates the app-level error boundary.
const STALE_CHUNK_RECOVERY_JS = `
(function () {
  try {
    var key = 'music-top10:chunk-reload-at';
    var last = Number(window.sessionStorage.getItem(key) || '0');
    if (!Number.isFinite(last) || Date.now() - last >= 30000) {
      window.sessionStorage.setItem(key, String(Date.now()));
      console.warn('[music-top10] A newer build is available; reloading.');
      window.location.reload();
    }
  } catch (_) {}
  throw new Error('This build asset is no longer available. Reload the page.');
})();
`;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

interface CachedStaticFile {
  content: Buffer;
  contentType: string;
  cacheControl: string;
}

// dist/ is small (~1.5 MB), so cache served static files and index.html in memory
// to avoid synchronous disk I/O on every request.
const staticFileCache = new Map<string, CachedStaticFile>();
let cachedIndexHtml: string | null = null;

function getIndexHtml(): string | null {
  if (cachedIndexHtml !== null) return cachedIndexHtml;
  const indexHtml = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtml)) return null;
  cachedIndexHtml = fs.readFileSync(indexHtml, 'utf-8');
  return cachedIndexHtml;
}

app.get('*', (c) => {
  const reqPath = new URL(c.req.url).pathname;
  if (reqPath.startsWith('/api/')) {
    return c.json({ error: 'Not Found' }, 404);
  }
  let decodedPath = reqPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    return c.text('Bad Request', 400);
  }
  const relPath = decodedPath.replace(/^[/\\]+/, '');
  const candidate = path.resolve(distDir, relPath);
  const insideDist = candidate.startsWith(distDir + path.sep);
  const baseName = path.basename(candidate);

  if (relPath.length > 0 && insideDist && !baseName.startsWith('.')) {
    const cached = staticFileCache.get(candidate);
    if (cached) {
      return new Response(new Uint8Array(cached.content), {
        status: 200,
        headers: {
          'Content-Type': cached.contentType,
          'Cache-Control': cached.cacheControl,
        },
      });
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const content = fs.readFileSync(candidate);
      const isHashedAsset = relPath.startsWith('assets/') || relPath.startsWith('assets\\');
      const entry: CachedStaticFile = {
        content,
        contentType: MIME[ext] || 'application/octet-stream',
        cacheControl:
          ext === '.html'
            ? 'no-cache'
            : isHashedAsset
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=86400',
      };
      if (staticFileCache.size < 256) {
        staticFileCache.set(candidate, entry);
      }
      return new Response(new Uint8Array(entry.content), {
        status: 200,
        headers: {
          'Content-Type': entry.contentType,
          'Cache-Control': entry.cacheControl,
        },
      });
    }
  }
  const isAssetRequest = relPath.startsWith('assets/') || relPath.startsWith('assets\\');
  if (isAssetRequest) {
    const ext = path.extname(relPath).toLowerCase();
    if (ext === '.js' || ext === '.mjs') {
      return new Response(STALE_CHUNK_RECOVERY_JS, {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
    c.header('Cache-Control', 'no-store');
    return c.text('Not Found', 404);
  }

  const indexHtml = getIndexHtml();
  if (indexHtml !== null) {
    c.header('Cache-Control', 'no-cache');
    return c.html(indexHtml);
  }
  return c.text('Build output dist/index.html not found. Run npm run build first.', 500);
});

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`🎵 Music Top 10 Story Screening Hall running at http://localhost:${info.port}`);
});
