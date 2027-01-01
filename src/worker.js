import { handleApi } from './api.js';
import { handleSub } from './sub.js';
import { PANEL_HTML } from './panel.js';
export { Gate } from './gate.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade') === 'websocket') {
      return env.GATE.get(env.GATE.idFromName('panel4')).fetch(request);
    }

    if (url.pathname.startsWith('/sub/')) return handleSub(request, env, url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return new Response(PANEL_HTML, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return new Response('Not Found', { status: 404 });
  },
};
