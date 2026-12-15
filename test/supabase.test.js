import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabase } from '../src/supabase.js';

test('Supabase server client uses secret key only in server request headers', async () => {
  let seen;
  const client = createSupabase({
    supabaseUrl: 'https://example.supabase.co/',
    supabaseSecretKey: 'sb_secret_test',
  }, async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  });
  const rows = await client.select('wishes', 'select=id&status=eq.live');
  assert.deepEqual(rows, [{ id: 1 }]);
  assert.equal(seen.url, 'https://example.supabase.co/rest/v1/wishes?select=id&status=eq.live');
  assert.equal(seen.init.headers.apikey, 'sb_secret_test');
  assert.equal(seen.init.headers.Authorization, 'Bearer sb_secret_test');
});

test('Supabase client surfaces database errors without swallowing them', async () => {
  const client = createSupabase({ supabaseUrl: 'https://example.supabase.co', supabaseSecretKey: 'secret' },
    async () => new Response(JSON.stringify({ message: 'permission denied', code: '42501' }), { status: 403 }));
  await assert.rejects(() => client.select('teachers'), /permission denied/);
});

test('Supabase configuration is mandatory outside demo mode', () => {
  assert.throws(() => createSupabase({ supabaseUrl: '', supabaseSecretKey: '' }), /required/);
});
