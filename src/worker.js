// Cloudflare Worker：仅处理本地镜像中不存在的请求，回源到原站
const ORIGIN = 'https://apxchain.shop';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const target = new URL(url.pathname + url.search, ORIGIN);

    const headers = new Headers(request.headers);
    // 去掉可能让源站返回 304 的条件缓存头
    headers.delete('if-none-match');
    headers.delete('if-modified-since');
    // Cloudflare 内部头不转发
    for (const key of [...headers.keys()]) {
      if (key.startsWith('cf-')) headers.delete(key);
    }

    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
    });

    const out = new Headers(upstream.headers);
    const location = out.get('location');
    if (location) out.set('location', location.replace(ORIGIN, url.origin));
    out.set('x-mirror', 'proxy');

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: out,
    });
  },
};
