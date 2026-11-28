// Corre los handlers de /api (escritos con la firma req/res de Vercel) como Netlify Functions.
export async function adaptar(handlerVercel, request) {
  const txt = await request.text();
  let body;
  try {
    body = txt ? JSON.parse(txt) : undefined;
  } catch {
    body = txt;
  }
  const req = { method: request.method, url: request.url, headers: Object.fromEntries(request.headers), body };

  let status = 200;
  let payload = "";
  const headers = {};
  const res = {
    setHeader(k, v) { headers[k] = v; return res; },
    status(s) { status = s; return res; },
    json(o) {
      headers["Content-Type"] = "application/json; charset=utf-8";
      payload = JSON.stringify(o);
      return res;
    },
  };

  await handlerVercel(req, res);
  return new Response(payload, { status, headers });
}
