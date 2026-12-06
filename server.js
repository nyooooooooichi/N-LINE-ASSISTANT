const http = require('node:http');

const PORT = process.env.PORT || 10000;
const OWNER = 'nyooooooooichi';
const REPO = 'N-LINE-ASSISTANT';
const BRANCH = 'main';
const FILE_PATH = 'voice/reminder.webm';
const ALLOWED_ORIGIN = 'https://nyooooooooichi.github.io';
const MAX_BYTES = 4 * 1024 * 1024;

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(body));
}

function cors(req, res) {
  const origin = req.headers.origin || '';
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Voice-Key');
}

async function githubRequest(url, options = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not configured');
  return fetch(url, {
    ...options,
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'N-LINE-ASSISTANT',
      ...(options.headers || {})
    }
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/health' && req.method === 'GET') {
    return send(res, 200, { ok: true, uploadConfigured: !!(process.env.GITHUB_TOKEN && process.env.VOICE_UPLOAD_KEY) });
  }

  if (url.pathname === '/api/voice' && req.method === 'GET') {
    try {
      const rawUrl = 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/' + BRANCH + '/' + FILE_PATH;
      const audio = await fetch(rawUrl, { cache: 'no-store' });
      if (!audio.ok) return send(res, audio.status === 404 ? 404 : 502, { error: 'Voice recording is not available yet' });
      const bytes = Buffer.from(await audio.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': audio.headers.get('content-type') || 'audio/webm',
        'Content-Length': bytes.length,
        'Cache-Control': 'public, max-age=60',
        'Access-Control-Allow-Origin': ALLOWED_ORIGIN
      });
      return res.end(bytes);
    } catch (error) {
      return send(res, 502, { error: 'Could not load shared voice' });
    }
  }

  if (url.pathname === '/api/voice' && req.method === 'POST') {
    if (!process.env.VOICE_UPLOAD_KEY || !process.env.GITHUB_TOKEN) {
      return send(res, 503, { error: 'Server upload settings are incomplete' });
    }
    if (req.headers['x-voice-key'] !== process.env.VOICE_UPLOAD_KEY) {
      return send(res, 401, { error: 'Upload key is incorrect' });
    }
    const contentType = req.headers['content-type'] || 'audio/webm';
    if (!/^audio\/(webm|mp4|ogg|wav)(;|$)/i.test(contentType)) {
      return send(res, 415, { error: 'Unsupported audio format' });
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BYTES) {
          req.destroy();
          return;
        }
        chunks.push(chunk);
      }
      if (!size) return send(res, 400, { error: 'Empty audio file' });

      const apiUrl = 'https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/' + FILE_PATH;
      let sha;
      const current = await githubRequest(apiUrl);
      if (current.ok) {
        const existing = await current.json();
        sha = existing.sha;
      } else if (current.status !== 404) {
        const detail = await current.text();
        return send(res, 502, { error: 'Could not check existing voice file', detail: detail.slice(0, 300) });
      }

      const payload = {
        message: 'Update shared N-LINE reminder voice',
        content: Buffer.concat(chunks).toString('base64'),
        branch: BRANCH
      };
      if (sha) payload.sha = sha;

      const saved = await githubRequest(apiUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!saved.ok) {
        const detail = await saved.text();
        return send(res, 502, { error: 'GitHub could not save the recording', detail: detail.slice(0, 400) });
      }
      return send(res, 200, { ok: true, message: 'Shared voice saved' });
    } catch (error) {
      return send(res, 500, { error: 'Voice upload failed', detail: String(error.message || error) });
    }
  }

  return send(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('N-LINE shared voice API listening on ' + PORT);
});
