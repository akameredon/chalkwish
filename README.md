# ChalkWish (working name)
Teachers post a short video wish; anyone can give. Platform fee: 0%.

## Try it on your computer (no money moves)
Node 22.13 or newer.

    npm install
    npm run demo      # http://localhost:3000 ; admin: /admin, password demo-admin-password

Flow: sign up as a teacher, post a wish, approve teacher then wish in /admin, give from the home page.

## Go live
1. Create a Paystack business account and confirm with Paystack that a donation platform using subaccounts is allowed.
2. Copy .env.example, fill it in, and load it: `node --env-file=.env src/server.js`.
3. In Paystack, set the webhook URL to https://yourdomain.com/webhooks/paystack.
4. Run behind HTTPS with PM2, one instance. Back up DATA_DIR (database, videos, ID files); keep it outside the web root.
5. Test with sk_test keys first, then make one small real gift and check it reaches the teacher's bank.

## Not built yet
Password reset, email notifications, automatic video length check (size is capped at 50MB),
video compression, a data-deletion screen (delete on request by hand).
