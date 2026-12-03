// 站点镜像脚本：抓取源站静态资源到 site/ 目录
import fs from 'node:fs';
import path from 'node:path';

const ORIGIN = process.env.ORIGIN || 'https://apxchain.shop';
const OUT_DIR = path.join(process.cwd(), 'site');
const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.svg']);
const ASSET_RE = /\/assets\/[A-Za-z0-9._-]+\.(?:js|css|png|jpe?g|svg|webp|gif|ico|woff2?|ttf|otf)/g;
const REL_ASSET_RE = /["'`(]assets\/[A-Za-z0-9._-]+\.(?:js|css|png|jpe?g|svg|webp|gif|ico|woff2?|ttf|otf)/g;
const STATIC_RE = /\/static\/[A-Za-z0-9._/-]+/g;

const seen = new Set();
const queue = ['/'];
let done = 0;
let failed = 0;

function savePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  return path.join(OUT_DIR, rel.endsWith('/') ? rel + 'index.html' : rel);
}

function extractRefs(content, urlPath) {
  const refs = new Set();
  for (const m of content.match(ASSET_RE) || []) refs.add(m);
  for (const m of content.match(REL_ASSET_RE) || []) refs.add('/' + m.replace(/^["'`(]/, ''));
  for (const m of content.match(STATIC_RE) || []) refs.add(m);
  for (const m of content.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g) || []) {
    const inner = m.replace(/^url\(\s*['"]?/, '').replace(/['"]?\s*\)$/, '');
    if (inner.startsWith('/') && !inner.startsWith('//')) refs.add(inner);
  }
  // 同时兼容相对当前资源目录的引用
  const baseDir = path.posix.dirname(urlPath);
  const result = [];
  for (let r of refs) {
    r = r.split('?')[0];
    if (!r || r.startsWith('data:') || /^https?:/i.test(r) || r.startsWith('//') || r.startsWith('#')) continue;
    if (!r.startsWith('/')) r = path.posix.join(baseDir, r);
    result.push(r);
  }
  return result;
}

async function download(urlPath) {
  const target = savePath(urlPath);
  const res = await fetch(ORIGIN + urlPath, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
      referer: ORIGIN + '/',
      accept: '*/*',
    },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buf);
  done++;
  const ext = path.extname(urlPath).toLowerCase();
  const isText = urlPath === '/' || TEXT_EXT.has(ext);
  if (isText && buf.length < 4 * 1024 * 1024) {
    for (const ref of extractRefs(buf.toString('utf8'), urlPath)) {
      if (!seen.has(ref)) {
        seen.add(ref);
        queue.push(ref);
      }
    }
  }
  console.log(`OK  ${urlPath} (${buf.length}B)`);
}

async function worker() {
  while (queue.length) {
    const urlPath = queue.shift();
    try {
      await download(urlPath);
    } catch (e) {
      failed++;
      console.log(`ERR ${urlPath} -> ${e.message}`);
    }
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
seen.add('/');

const started = Date.now();
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`\n镜像完成：${done} 个文件，失败 ${failed} 个，耗时 ${((Date.now() - started) / 1000).toFixed(1)}s -> ${OUT_DIR}`);
