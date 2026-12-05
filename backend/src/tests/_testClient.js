const { PassThrough } = require('node:stream');
const http = require('node:http');

function invokeApp(app, path, { method = 'GET', body, token, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.url = path;
    req.originalUrl = path;
    req.method = method;
    req.headers = {
      host: 'localhost:5000',
      'content-type': 'application/json',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    if (token) req.headers.authorization = `Bearer ${token}`;

    const rawBody = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    if (rawBody) {
      req.headers['content-length'] = String(rawBody.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      const result = origEnd(chunk, encoding, cb);
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      resolve({ status: res.statusCode, json, text, headers: res.getHeaders() });
      return result;
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else if (!res.writableEnded) {
        res.statusCode = 404;
        res.end(JSON.stringify({ success: false, message: 'Not Found' }));
      }
    });

    process.nextTick(() => {
      if (rawBody) req.push(rawBody);
      req.push(null);
    });
  });
}

module.exports = { invokeApp };

