# Crown of Ayiti store: setup

Files: index.html, netlify.toml, package.json, netlify/functions/paypal.mjs. Keep this folder structure.

## 1. PayPal (Elda's account)
1. Elda creates a PayPal Business account (developer.paypal.com > Apps & Credentials).
2. Create a REST app in **Sandbox** first. Copy its Client ID and Secret.
3. Card payments appear only if enabled and eligible on her PayPal Business account.

## 2. Deploy (Netlify Drop does NOT run functions; use Git or the CLI)
- CLI: `npm i -g netlify-cli`, then `netlify deploy --prod` inside this folder, or connect the folder as a GitHub repo in Netlify.

## 3. Environment variables (Netlify > Site settings > Environment variables)
- PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET (secret: never put in index.html)
- PAYPAL_ENV = sandbox (use live only after testing)
- PRODUCT_PRICE = 29.99 (launch price; this is the amount actually charged)
- COMPARE_PRICE = 34.99 (display only, shown struck through with a Launch price tag). When the launch ends: set PRODUCT_PRICE to 34.99, delete COMPARE_PRICE, redeploy.
- SHIPPING_FLAT = flat shipping in dollars (0 if free; her decision). Decided so far: 4.95
- FREE_SHIPPING_OVER = optional. Orders with a product subtotal above this amount ship free. Decided so far: 35
- TAX_RATE = decimal, e.g. 0.065 (confirm with her accountant). Use 0 for no tax.
- TAX_STATE = two-letter state, e.g. FL. Tax is charged ONLY on orders shipped to this state. Required whenever TAX_RATE is above 0.
- ADMIN_TOKEN = a long random string, to view paid orders
Checkout stays disabled until all of PRICE, SHIPPING_FLAT, TAX_RATE and the PayPal keys are set.

## 4. Test, then go live
1. Make a sandbox buyer account and place a test order. It should show an order ID.
2. View paid orders: `curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" https://YOURSITE/.netlify/functions/paypal`
3. Switch PAYPAL_ENV to live with her live keys and redeploy. Do one real small test.

## Security notes
- Price, shipping and tax are computed on the server; the browser cannot change them.
- Orders are saved as pending, then marked paid only after the server verifies the PayPal capture (status and exact amount). Repeat capture calls cannot double-process an order.
- Customer details live in Netlify Blobs (private). Only the admin-token request can read them.

## Domain (GoDaddy). The brand is now Crown of Ayiti; choose a new domain, and treat crownbynatureco.com below as the old one
1. Netlify: Site > Domain management > Add a domain > crownbynatureco.com (do NOT choose Netlify DNS).
2. GoDaddy DNS (Elda does this, or invites you via GoDaddy Delegate Access): A record `@` -> 75.2.60.5, and CNAME `www` -> YOUR-SITE.netlify.app.
3. Delete GoDaddy's default "Parked" A record.
4. Wait for Netlify to verify (minutes to 48 hours); HTTPS turns on automatically. Pick www or bare domain as primary.
5. Deploy the full project to this SAME Netlify site (CLI: `netlify link` then `netlify deploy --prod`) so the domain stays attached.

## Order notifications (email)
PayPal also emails the Business account for every payment. On top of that, the backend emails the store and the customer after a verified payment, using Resend (resend.com).
1. Create a Resend account, add the domain crownbynatureco.com, and add the DNS records Resend shows into GoDaddy. Wait until it says Verified.
2. Create an API key in Resend.
3. Add these Netlify environment variables, then redeploy:
   - RESEND_API_KEY = the Resend key
   - FROM_EMAIL = Crown of Ayiti <orders@YOUR-NEW-DOMAIN>
   - NOTIFY_EMAIL = crownbynature@gmail.com (add more addresses separated by commas)
If an email fails, the order is still saved as paid and marked notified:false in the admin list. Check it before shipping.
