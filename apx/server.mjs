// 本地站点服务器：优先返回 site/ 下的镜像文件，缺失的资源/接口反向代理到源站
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.join(__dirname, 'site');
const ORIGIN = process.env.ORIGIN || 'https://apxchain.shop';
const originUrl = new URL(ORIGIN);
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveLocal(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  const abs = path.resolve(SITE_DIR, rel);
  if (!abs.startsWith(path.resolve(SITE_DIR) + path.sep) && abs !== path.resolve(SITE_DIR)) return null;
  return abs;
}

function serveFile(req, res, abs) {
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(abs).toLowerCase();
  const hashed = /-[A-Za-z0-9_]{8,}\.(?:js|css|png|jpe?g|svg|webp|woff2?|ttf|otf|ico)$/.test(abs);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    'X-Mirror': 'local',
  });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(abs).pipe(res);
  return true;
}

function proxy(req, res) {
  const headers = { ...req.headers, host: originUrl.host, 'accept-encoding': 'identity' };
  delete headers['content-length'];
  const client = originUrl.protocol === 'https:' ? https : http;
  const upstream = client.request(
    {
      protocol: originUrl.protocol,
      hostname: originUrl.hostname,
      port: originUrl.port || (originUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers,
      timeout: 20000,
    },
    (up) => {
      const outHeaders = { ...up.headers };
      for (const h of ['connection', 'keep-alive', 'transfer-encoding']) delete outHeaders[h];
      if (outHeaders.location) {
        outHeaders.location = outHeaders.location.replace(ORIGIN, `http://${req.headers.host || 'localhost'}`);
      }
      outHeaders['x-mirror'] = 'proxy';
      res.writeHead(up.statusCode || 502, outHeaders);
      up.pipe(res);
    }
  );
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', (e) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`上游请求失败: ${e.message}`);
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  const urlPath = req.url || '/';
  if (req.method === 'GET' || req.method === 'HEAD') {
    const abs = resolveLocal(urlPath);
    if (abs && serveFile(req, res, abs)) return;
    // 找不到本地文件时，回源获取（保证新资源/接口仍可用）
    return proxy(req, res);
  }
  return proxy(req, res);
});

server.listen(PORT, HOST, () => {
  console.log(`站点已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`本地镜像目录: ${SITE_DIR}`);
  console.log(`回源地址: ${ORIGIN}`);
});
