// Safina Desktop integration for REAL MEDIA. Only this trusted entry is loaded
// by Electron. The renderer cannot launch Node, select a data root or read keys.
const fs = require('node:fs/promises');
const path = require('node:path');
const { PassThrough, Readable } = require('node:stream');

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const client = /^(?:(?:index|gallery)\.html|(?:gallery|i18n|generate|creator|picker|motion)\.js|(?:gallery|creator|picker)\.css|(?:ark|openai|bailian|antdigital)-logo\.svg)$/;
const galleryImage = /^media\/prompt\/(?:thumbs\/(?:sm\/)?|images\/)[\w-]+\.(?:webp|jpg|jpeg|png)$/i;
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'; object-src 'none'";
const headers = (type) => ({
  'Content-Type': type, 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
});

// Bridge the original streaming Node handlers to Electron's internal Fetch
// protocol. No TCP socket is bound and no provider credentials enter a frame.
function proxy(handleApi, req, url) {
  const input = req.body ? Readable.fromWeb(req.body) : Readable.from([]);
  input.method = req.method;
  input.url = url.pathname + url.search;
  input.headers = { host: 'localhost', 'content-type': req.headers.get('content-type') || '' };
  input.socket = { remoteAddress: '127.0.0.1' };
  return new Promise((resolve, reject) => {
    const output = new PassThrough();
    const responseHeaders = new Headers();
    output.on('error', reject);
    output.setHeader = (key, value) => responseHeaders.set(key, value);
    output.writeHead = (status, fields) => {
      output.headersSent = true;
      for (const [key, value] of Object.entries(fields)) responseHeaders.set(key, String(value));
      const body = req.method === 'HEAD' ? null : Readable.toWeb(output);
      resolve(new Response(body, { status, headers: responseHeaders }));
    };
    handleApi(input, output).catch(reject);
  });
}

exports.openStudio = async function openStudio(root, keys = new Map()) {
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, 'works.js'), 'window.GALLERY_WORKS = [];\n', { flag: 'wx' })
    .catch((error) => { if (error.code !== 'EEXIST') throw error; });
  (await import('./server/storage.mjs')).setStoragePath(root);
  (await import('./server/config.mjs')).setDesktopKeys(keys);
  const { loadPreferences, settings } = await import('./server/preferences.mjs');
  loadPreferences();
  const { handleApi } = await import('./server/api.mjs');
  const { finishArchiveWrites, jobStats } = await import('./server/jobs.mjs');
  const { loadGallery, setThumbnailer } = await import('./server/gallery.mjs');
  if (process.versions.electron) {
    const { nativeImage } = require('electron');
    setThumbnailer(async file => {
      const thumb = await nativeImage.createThumbnailFromPath(file, { width: 640, height: 640 });
      return thumb.isEmpty() ? null : thumb.toPNG();
    });
  }
  const { importFiles } = await import('./server/import.mjs');
  return {
    settings,
    importFiles,
    finishArchiveWrites,
    jobStats,
    async request(req) {
      const url = new URL(req.url);
      if (url.protocol !== 'safina-media:' || url.host !== 'studio') return new Response(null, { status: 403 });
      const name = url.pathname.slice(1) || 'index.html';
      if (name.startsWith('api/')) {
        // Provider URLs and environment variable names may only be set by editing
        // the local non-secret config. A frame cannot repoint existing keys.
        if (/^api\/providers\/(?:config|test)\/*$/.test(name)) return new Response(null, { status: 403 });
        if (name === 'api/session/spend' && req.method !== 'GET') return new Response(null, { status: 403 });
        return proxy(handleApi, req, url);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return new Response(null, { status: 405 });
      if (name === 'inter.woff2') {
        const bundled = path.join(__dirname, name);
        const data = await fs.readFile(bundled).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return fs.readFile(require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));
        });
        return new Response(req.method === 'HEAD' ? null : data, { headers: headers(types['.woff2']) });
      }
      if (name === 'works.js' || name === 'works.json') {
        // Never execute code from a user-selected project or a writable folder.
        const json = JSON.stringify(await loadGallery());
        if (name === 'works.json') return new Response(req.method === 'HEAD' ? null : json, { headers: headers(types['.json']) });
        return new Response('window.GALLERY_WORKS = JSON.parse(' + JSON.stringify(json) + ');',
          { headers: headers(types['.js']) });
      }
      const image = galleryImage.test(name);
      if (!image && !client.test(name)) return new Response(null, { status: 404 });
      const file = path.join(image ? root : __dirname, name);
      try {
        if (image) {
          const rel = path.relative(await fs.realpath(root), await fs.realpath(file));
          if (path.isAbsolute(rel) || rel.startsWith('..')) return new Response(null, { status: 403 });
        }
        const data = await fs.readFile(file);
        return new Response(req.method === 'HEAD' ? null : data, {
          headers: headers(types[path.extname(file).toLowerCase()]),
        });
      } catch (error) {
        if (error.code === 'ENOENT') return new Response(null, { status: 404 });
        throw error;
      }
    },
  };
};
