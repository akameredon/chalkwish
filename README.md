# ChalkWish deployment configuration

ChalkWish production data must live in the existing Supabase project. Local SQLite is not a production data store.

Required Vercel environment variables:
- `SUPABASE_URL`: the project's HTTPS URL.
- `SUPABASE_SECRET_KEY`: the server-only Supabase secret key. Never prefix it with `NEXT_PUBLIC_`, expose it in HTML, or commit it.
- `PAYSTACK_SECRET_KEY`: Paystack secret key.
- `ADMIN_PASSWORD`: at least 12 characters.
- `SESSION_SECRET`: at least 32 characters.
- `BASE_URL`: the public HTTPS ChalkWish URL.
- `DEMO_MODE=false`.

The Supabase schema already deployed for project `ligkirecuxymqotcoube` is authoritative:
`teachers`, `wishes`, `gifts`, `reports`, `wish_delivery_claims`, and `gift_fulfillments`.

The Supabase adapter in `src/supabase.js` is server-only and uses the secret key for database and Storage requests. Never import it from browser code. Because the secret key bypasses RLS, every route must enforce its own session/role authorization before calling write methods. Public reads must explicitly select only safe columns; never return teacher bank details, proof paths, or private delivery addresses.

Do not deploy until the Express routes have been migrated from the legacy SQLite calls to this adapter and the end-to-end tests pass.
