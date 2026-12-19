'use strict';
// Polidados online — servidor sem dependências (Node 16+).  node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = +process.env.PORT || 3000, HOST = process.env.HOST || '0.0.0.0';
const TRUST = process.env.TRUST_PROXY === '1', FORCE_HTTPS = process.env.FORCE_HTTPS === '1';
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const APK_ORIGINS = new Set(['http://localhost', 'https://localhost', 'capacitor://localhost']);
const MAX_ROOMS = +process.env.MAX_ROOMS || 500, MAX_BODY = 256 * 1024, MAX_STATE = 200 * 1024;
const ID = /^[0-9a-f]{16}$/, KEY = /^[0-9a-f]{32,96}$/, CODE = /^[A-HJ-NP-Z]{4}$/;
const rooms = new Map(), CL = new Map(), sseIp = new Map(), hits = new Map();

// ---- página (recarregada com segurança se alterar no disco)
const indexPath = path.join(__dirname, 'public', 'index.html');
let cachedHtml = '<!doctype html><meta charset="utf-8"><title>Polidados</title><h1>index.html não encontrado</h1>';
let cachedMtime = 0;
function getHtml() {
  try {
    const st = fs.statSync(indexPath);
    if (st.mtimeMs !== cachedMtime) {
      cachedHtml = fs.readFileSync(indexPath, 'utf8');
      cachedMtime = st.mtimeMs;
    }
  } catch (e) {
    console.error('aviso index.html:', e && e.message);
  }
  return cachedHtml;
}
function renderPageWithNonce() {
  const nonce = crypto.randomBytes(16).toString('base64');
  const html = getHtml().replace(/<script\b([^>]*)>/i, (_, attrs) => {
    if (/nonce=/i.test(attrs)) return `<script${attrs}>`;
    return `<script nonce="${nonce}"${attrs}>`;
  });
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https: http:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests`;
  return { html, csp };
}

const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'Origin-Agent-Cluster': '?1',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'cross-origin'
};
const isHttps = req => !!req.socket.encrypted || (TRUST && req.headers['x-forwarded-proto'] === 'https');
const ipOf = req => TRUST && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',').pop().trim() : req.socket.remoteAddress;
const originOk = req => {
  const o = req.headers.origin;
  if (!o) return false;
  if (APK_ORIGINS.has(o) || ORIGINS.includes(o)) return true;
  try { return new URL(o).host === req.headers.host; } catch (_) { return false; }
};
const H = (req, extra) => {
  const h = { ...SEC, ...extra };
  if (isHttps(req)) h['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  const o = req.headers.origin;
  if (o && (APK_ORIGINS.has(o) || ORIGINS.includes(o))) {
    h['Access-Control-Allow-Origin'] = o;
    h['Vary'] = h['Vary'] ? h['Vary'] + ', Origin' : 'Origin';
  }
  return h;
};
const send = (req, res, c, o) => {
  res.writeHead(c, H(req, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }));
  res.end(JSON.stringify(o));
};

// ---- limites de uso por IP
function limit(ip, key, max, win) {
  const k = key + '|' + ip, n = Date.now();
  let h = hits.get(k);
  if (!h || n > h.r) { h = { r: n + win, c: 0 }; hits.set(k, h); }
  return ++h.c <= max;
}
setInterval(() => {
  const n = Date.now();
  for (const [k, h] of hits) if (n > h.r) hits.delete(k);
  for (const [c, r] of rooms) if (n - r.t > 12 * 3600e3) { rooms.delete(c); CL.delete(c); }
}, 60e3).unref();

// ---- utilitários
const sha = s => crypto.createHash('sha256').update(s).digest();
const pub = r => ({ host: r.host, pl: r.pl.map(x => ({ id: x.id, name: x.name })), st: r.st, rev: r.rev, state: r.state });
const bcast = code => {
  const r = rooms.get(code), s = CL.get(code);
  if (!r || !s) return;
  const msg = 'data: ' + JSON.stringify(pub(r)) + '\n\n';
  s.forEach(x => x.write(msg));
};
const code4 = () => {
  let c;
  do c = [...Array(4)].map(() => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('');
  while (rooms.has(c));
  return c;
};
const nm = n => String(n || '').replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').trim().slice(0, 14) || 'Jogador';
const auth = (r, b) => {
  if (!ID.test(b.id) || !KEY.test(b.key)) return null;
  const p = r.pl.find(x => x.id === b.id);
  return p && crypto.timingSafeEqual(p.kh, sha(b.key)) ? p : null;
};
function body(req) {
  return new Promise((ok, no) => {
    let n = 0, over = false;
    const a = [];
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { if (!over) { over = true; no(413); } } else a.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(a).toString('utf8') || '{}')); } catch (e) { no(400); } });
    req.on('error', () => no(400));
  });
}
const strip = o => JSON.stringify(o, (k, v) => k === 'd0' ? undefined : v);
function parseState(r, s, actor) {
  if (typeof s !== 'string' || s.length > MAX_STATE) return null;
  let g; try { g = JSON.parse(s); } catch (e) { return null; }
  if (!g || !Array.isArray(g.ps) || g.ps.length !== r.pl.length || !Number.isInteger(g.cur) || g.cur < 0 || g.cur >= g.ps.length) return null;
  for (let i = 0; i < g.ps.length; i++) {
    if (!g.ps[i] || g.ps[i].uid !== r.pl[i].id) return null;
    if (r.g && i !== actor && strip(g.ps[i]) !== strip(r.g.ps[i])) return null;
  }
  return g;
}
const turnOf = g => g.over ? null : g.ps[g.cur].uid;

// ---- servidor
const server = http.createServer(async (req, res) => {
  try {
    if (FORCE_HTTPS && !isHttps(req)) {
      res.writeHead(308, { Location: 'https://' + req.headers.host + req.url });
      return res.end();
    }
    const ip = ipOf(req), p = (req.url || '/').split('?')[0];
    if (!limit(ip, 'all', 300, 10e3)) return send(req, res, 429, { err: 'Muitas requisições. Aguarde um pouco.' });

    if (req.method === 'OPTIONS' && p.startsWith('/api/')) {
      if (!originOk(req)) return send(req, res, 403, { err: 'Origem não permitida' });
      res.writeHead(204, H(req, {
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600'
      }));
      return res.end();
    }

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      const { html, csp } = renderPageWithNonce();
      res.writeHead(200, H(req, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp, 'Cache-Control': 'no-cache' }));
      return res.end(html);
    }
    if (req.method === 'GET' && p === '/favicon.ico') { res.writeHead(204, H(req, {})); return res.end(); }
    if (req.method === 'GET' && (p === '/api/ping' || p === '/healthz')) return send(req, res, 200, { ok: 1 });
    if (req.method === 'GET' && p.startsWith('/api/state/')) {
      const c = p.slice(11), r = CODE.test(c) && rooms.get(c);
      return r ? send(req, res, 200, pub(r)) : send(req, res, 404, { gone: 1 });
    }
    if (req.method === 'GET' && p.startsWith('/api/events/')) {
      const code = p.slice(12), r = CODE.test(code) && rooms.get(code);
      if (!limit(ip, 'sse', 60, 60e3)) return send(req, res, 429, { err: 'Muitas conexões' });
      const n = sseIp.get(ip) || 0;
      if (n >= 20 || (r && (CL.get(code) || new Set()).size >= 14)) return send(req, res, 429, { err: 'Muitas conexões' });
      res.writeHead(200, H(req, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }));
      if (!r) { res.end('data: {"gone":1}\n\n'); return; }
      sseIp.set(ip, n + 1);
      res.write('data: ' + JSON.stringify(pub(r)) + '\n\n');
      if (!CL.has(code)) CL.set(code, new Set());
      CL.get(code).add(res);
      const ka = setInterval(() => res.write(': k\n\n'), 25e3);
      req.on('close', () => { clearInterval(ka); const s = CL.get(code); s && s.delete(res); sseIp.set(ip, Math.max(0, (sseIp.get(ip) || 1) - 1)); });
      return;
    }
    if (req.method === 'GET' && p.startsWith('/img/')) {
      const dir = path.join(__dirname, 'public', 'img'), f = path.normalize(path.join(__dirname, 'public', decodeURIComponent(p))), ext = path.extname(f).toLowerCase();
      const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
      if (!f.startsWith(dir + path.sep) || !MIME[ext]) return send(req, res, 404, { err: 'Não encontrado' });
      return fs.readFile(f, (e, d) => {
        if (e) return send(req, res, 404, { err: 'Não encontrado' });
        res.writeHead(200, H(req, { 'Content-Type': MIME[ext], 'Cache-Control': 'public, max-age=3600' }));
        res.end(d);
      });
    }
    if (!p.startsWith('/api/')) return send(req, res, 404, { err: 'Não encontrado' });
    if (req.method !== 'POST') return send(req, res, 405, { err: 'Método não permitido' });
    if (!originOk(req)) return send(req, res, 403, { err: 'Origem não permitida' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(req, res, 415, { err: 'Use JSON' });

    let b;
    try { b = await body(req); } catch (c) {
      res.setHeader('Connection', 'close');
      return send(req, res, c === 413 ? 413 : 400, { err: c === 413 ? 'Pedido grande demais' : 'Pedido inválido' });
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return send(req, res, 400, { err: 'Pedido inválido' });

    const a = p.slice(5);
    if (a === 'create') {
      if (!limit(ip, 'create', 10, 10 * 60e3)) return send(req, res, 429, { err: 'Limite de salas criadas atingido. Tente mais tarde.' });
      if (!ID.test(b.id) || !KEY.test(b.key)) return send(req, res, 400, { err: 'Identidade inválida' });
      if (rooms.size >= MAX_ROOMS) return send(req, res, 503, { err: 'Servidor lotado. Tente mais tarde.' });
      const c = code4();
      rooms.set(c, { host: b.id, pl: [{ id: b.id, kh: sha(b.key), name: nm(b.name) }], st: 'lobby', rev: 0, state: '', g: null, turn: null, t: Date.now() });
      return send(req, res, 200, { code: c });
    }

    const code = String(b.code || '').toUpperCase();
    const r = CODE.test(code) && rooms.get(code);
    if (!r || a === 'join') { if (!limit(ip, 'try', 40, 60e3)) return send(req, res, 429, { err: 'Muitas tentativas. Aguarde um minuto.' }); }
    if (!r) return send(req, res, 200, { err: 'Sala não encontrada' });
    r.t = Date.now();

    if (a === 'join') {
      if (!ID.test(b.id) || !KEY.test(b.key)) return send(req, res, 400, { err: 'Identidade inválida' });
      const me = r.pl.find(x => x.id === b.id);
      if (me) return send(req, res, 200, crypto.timingSafeEqual(me.kh, sha(b.key)) ? { ok: 1 } : { err: 'Identidade inválida' });
      if (r.st !== 'lobby') return send(req, res, 200, { err: 'O jogo dessa sala já começou' });
      if (r.pl.length >= 6) return send(req, res, 200, { err: 'Sala cheia (6/6)' });
      r.pl.push({ id: b.id, kh: sha(b.key), name: nm(b.name) });
      bcast(code);
      return send(req, res, 200, { ok: 1 });
    }

    const me = auth(r, b);
    if (!me) return send(req, res, 200, { err: 'Você não está nesta sala' });

    if (a === 'leave') {
      if (r.st === 'lobby') {
        r.pl = r.pl.filter(x => x.id !== b.id);
        if (!r.pl.length) {
          rooms.delete(code);
          (CL.get(code) || []).forEach(x => x.end('data: {"gone":1}\n\n'));
          CL.delete(code);
        } else {
          if (r.host === b.id) r.host = r.pl[0].id;
          bcast(code);
        }
      }
      return send(req, res, 200, { ok: 1 });
    }
    if (a === 'start') {
      if (r.host !== b.id) return send(req, res, 200, { err: 'Só o anfitrião pode começar' });
      if (r.st !== 'lobby') return send(req, res, 200, { err: 'Já começou' });
      const g = parseState(r, b.state, -1);
      if (!g) return send(req, res, 200, { err: 'Estado inválido' });
      r.st = 'play'; r.rev = 1; r.state = b.state; r.g = g; r.turn = turnOf(g);
      bcast(code);
      return send(req, res, 200, { ok: 1 });
    }
    if (a === 'state') {
      if (r.st !== 'play') return send(req, res, 200, { err: 'Jogo não iniciado' });
      if (b.id !== r.turn) return send(req, res, 200, { err: 'Não é a sua vez' });
      if (!Number.isInteger(b.rev) || b.rev <= r.rev) return send(req, res, 200, { err: 'Versão antiga' });
      const g = parseState(r, b.state, r.pl.findIndex(x => x.id === b.id));
      if (!g) return send(req, res, 200, { err: 'Estado inválido' });
      r.rev = b.rev; r.state = b.state; r.g = g; r.turn = turnOf(g);
      bcast(code);
      return send(req, res, 200, { ok: 1 });
    }
    send(req, res, 404, { err: 'Não encontrado' });
  } catch (e) {
    console.error('erro:', e && e.message);
    try { if (!res.headersSent) send(req, res, 500, { err: 'Erro interno' }); else res.end(); } catch (_) {}
  }
});

server.headersTimeout = 10e3;
server.requestTimeout = 15e3;
server.keepAliveTimeout = 5e3;
server.maxHeadersCount = 50;
server.listen(PORT, HOST, () => console.log('Polidados online em http://localhost:' + PORT));
process.on('uncaughtException', e => console.error('uncaught:', e && e.message));
process.on('unhandledRejection', e => console.error('rejection:', e && e.message));
for (const s of ['SIGTERM', 'SIGINT']) {
  process.on(s, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3e3).unref(); });
}
