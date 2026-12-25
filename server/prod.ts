import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { compress } from 'hono/compress';
import { apiApp } from './app.js';

const app = new Hono();

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.cn; font-src 'self' data: https://fonts.gstatic.cn; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

// Baseline security headers for public deployment
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'SAMEORIGIN');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  if (
    c.req.header('x-forwarded-proto') === 'https' ||
    c.req.url.startsWith('https://')
  ) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (!c.res.headers.has('Content-Security-Policy')) {
    c.header('Content-Security-Policy', APP_CSP);
  }
});

// Gzip/deflate compression for dynamic API JSON (skip binary/Range media proxy streams
// and skip static assets, which are served from the pre-compressed Brotli/Gzip cache below)
const compressMw = compress();
app.use('*', async (c, next) => {
  const p = c.req.path;
  if (!p.startsWith('/api/') || p.startsWith('/api/proxy/')) {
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

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json']);

interface CachedStaticFile {
  raw: Buffer;
  gzip?: Buffer;
  br?: Buffer;
  etag: string;
  contentType: string;
  cacheControl: string;
  compressible: boolean;
}

// dist/ is small (~1.5 MB), so cache served static files and index.html in memory
// with pre-computed Brotli/Gzip buffers to avoid per-request disk I/O and compression CPU.
const staticFileCache = new Map<string, CachedStaticFile>();
let cachedIndexHtml: CachedStaticFile | null = null;

function buildCachedFile(raw: Buffer, ext: string, cacheControl: string): CachedStaticFile {
  const compressible = COMPRESSIBLE_EXTS.has(ext);
  const shouldCompress = compressible && raw.byteLength >= 512;
  const etag = `W/"${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`;
  return {
    raw,
    gzip: shouldCompress ? zlib.gzipSync(raw, { level: 6 }) : undefined,
    br: shouldCompress
      ? zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
        })
      : undefined,
    etag,
    contentType: MIME[ext] || 'application/octet-stream',
    cacheControl,
    compressible,
  };
}

function etagMatches(headerValue: string | undefined, etag: string): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (trimmed === '*') return true;
  return trimmed
    .split(',')
    .map((part) => part.trim())
    .some((part) => part === etag || part === etag.replace(/^W\//, '') || `W/${part}` === etag);
}

function serveCachedAsset(c: Context, entry: CachedStaticFile): Response {
  const headers: Record<string, string> = {
    'Content-Type': entry.contentType,
    'Cache-Control': entry.cacheControl,
    ETag: entry.etag,
  };
  if (entry.compressible) {
    headers.Vary = 'Accept-Encoding';
  }
  if (etagMatches(c.req.header('if-none-match'), entry.etag)) {
    return new Response(null, { status: 304, headers });
  }

  const acceptEncoding = (c.req.header('accept-encoding') || '').toLowerCase();
  let body: Buffer = entry.raw;
  if (entry.br && acceptEncoding.includes('br')) {
    body = entry.br;
    headers['Content-Encoding'] = 'br';
  } else if (entry.gzip && acceptEncoding.includes('gzip')) {
    body = entry.gzip;
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = String(body.byteLength);

  return new Response(new Uint8Array(body), {
    status: 200,
    headers,
  });
}

function getIndexHtml(): CachedStaticFile | null {
  if (cachedIndexHtml !== null) return cachedIndexHtml;
  const indexHtml = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtml)) return null;
  const raw = fs.readFileSync(indexHtml);
  cachedIndexHtml = buildCachedFile(raw, '.html', 'no-cache');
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
      return serveCachedAsset(c, cached);
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const raw = fs.readFileSync(candidate);
      const isHashedAsset = relPath.startsWith('assets/') || relPath.startsWith('assets\\');
      const cacheControl =
        ext === '.html'
          ? 'no-cache'
          : isHashedAsset
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=86400';
      const entry = buildCachedFile(raw, ext, cacheControl);
      if (staticFileCache.size < 256) {
        staticFileCache.set(candidate, entry);
      }
      return serveCachedAsset(c, entry);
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
    return serveCachedAsset(c, indexHtml);
  }
  return c.text('Build output dist/index.html not found. Run npm run build first.', 500);
});

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`🎵 Music Top 10 Story Screening Hall running at http://localhost:${info.port}`);
});
