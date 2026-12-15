import crypto from 'node:crypto';

/**
 * Server-only Supabase Data API client for ChalkWish.
 * Uses the project secret key; never import this module into browser code.
 * All user-facing reads/writes must be authorized by the Express session first.
 */
export function createSupabase(config, fetchImpl = fetch) {
  const { supabaseUrl, supabaseSecretKey } = config;
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required');
  }
  const base = supabaseUrl.replace(/\/$/, '');
  const headers = {
    apikey: supabaseSecretKey,
    Authorization: `Bearer ${supabaseSecretKey}`,
  };

  async function request(path, { method = 'GET', body, prefer, headers: extra = {} } = {}) {
    const response = await fetchImpl(`${base}/rest/v1/${path}`, {
      method,
      headers: {
        ...headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(prefer ? { Prefer: prefer } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); }
      catch { throw new Error('Supabase returned an invalid response'); }
    }
    if (!response.ok) {
      const error = new Error(data?.message || data?.hint || `Supabase request failed (${response.status})`);
      error.status = response.status;
      error.code = data?.code;
      throw error;
    }
    return data;
  }

  const encode = (value) => encodeURIComponent(String(value));
  return Object.freeze({
    select: (table, query = 'select=*') => request(`${encode(table)}?${query}`),
    insert: (table, row) => request(encode(table), {
      method: 'POST', body: row, prefer: 'return=representation',
    }),
    update: (table, query, patch) => request(`${encode(table)}?${query}`, {
      method: 'PATCH', body: patch, prefer: 'return=representation',
    }),
    remove: (table, query) => request(`${encode(table)}?${query}`, { method: 'DELETE' }),
    rpc: (name, args = {}) => request(`rpc/${encode(name)}`, { method: 'POST', body: args }),
    async upload(bucket, objectPath, file, contentType) {
      const safeBucket = encode(bucket);
      const safePath = objectPath.split('/').map(encode).join('/');
      const response = await fetchImpl(`${base}/storage/v1/object/${safeBucket}/${safePath}`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': contentType || 'application/octet-stream',
          'x-upsert': 'false',
        },
        body: file,
        signal: AbortSignal.timeout(30000),
      });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch {}
      if (!response.ok) throw new Error(data?.message || `Supabase Storage upload failed (${response.status})`);
      return data;
    },
    // Random object names avoid trusting user-provided filenames.
    objectName(extension) {
      return `${crypto.randomUUID()}.${String(extension).replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
    },
  });
}
