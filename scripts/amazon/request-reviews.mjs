// scripts/amazon/request-reviews.mjs
// Sends Amazon's own "Request a Review" (Solicitations API: productReviewAndSellerFeedback) for shipped
// orders about 7 days after expected delivery. Amazon writes the email itself; it is allowed once per
// order, only 5-30 days after delivery, and contains no incentive. Order IDs only are logged.
// Usage: node scripts/amazon/request-reviews.mjs [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../seo/lib/google.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = loadEnv(path.join(ROOT, '.env'));
const DRY = process.argv.includes('--dry-run');
const LOG = path.join(ROOT, 'scripts/amazon/review-requests-log.json');
const MKT = env.AMAZON_MARKETPLACE_ID || 'A21TJRUUN4KGV';
const EP = env.AMAZON_SP_API_ENDPOINT || 'https://sellingpartnerapi-eu.amazon.com';
const DAY = 864e5;
const WAIT_DAYS = 7; // days after expected delivery

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : {};

async function token() {
  const r = await fetch('https://api.amazon.com/auth/o2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.AMAZON_REFRESH_TOKEN, client_id: env.AMAZON_LWA_CLIENT_ID, client_secret: env.AMAZON_LWA_CLIENT_SECRET }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('LWA token failed: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

const t = await token();
const H = { 'x-amz-access-token': t };
const after = new Date(Date.now() - 45 * DAY).toISOString();

const orders = [];
let next = '';
do {
  const q = next ? `NextToken=${encodeURIComponent(next)}&MarketplaceIds=${MKT}` : `MarketplaceIds=${MKT}&CreatedAfter=${after}&OrderStatuses=Shipped`;
  const j = await (await fetch(`${EP}/orders/v0/orders?${q}`, { headers: H })).json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  orders.push(...(j.payload?.Orders || []));
  next = j.payload?.NextToken || '';
  if (next) await sleep(1100);
} while (next);

let sent = 0, skipped = 0, failed = 0;
for (const o of orders) {
  const id = o.AmazonOrderId;
  if (log[id]) { skipped++; continue; }
  const base = o.EarliestDeliveryDate || o.LatestDeliveryDate;
  const due = base ? Date.parse(base) + WAIT_DAYS * DAY : Date.parse(o.LatestShipDate || o.PurchaseDate) + (WAIT_DAYS + 4) * DAY;
  if (Date.now() < due) { skipped++; continue; }

  const s = await (await fetch(`${EP}/solicitations/v1/orders/${id}?marketplaceIds=${MKT}`, { headers: H })).json();
  await sleep(1100);
  const ok = (s._links?.actions || []).some((a) => a.name === 'productReviewAndSellerFeedback');
  if (!ok) { skipped++; continue; }

  if (DRY) { console.log('would request', id, o.PurchaseDate.slice(0, 10)); sent++; continue; }
  const r = await fetch(`${EP}/solicitations/v1/orders/${id}/solicitations/productReviewAndSellerFeedback?marketplaceIds=${MKT}`, { method: 'POST', headers: H });
  await sleep(1100);
  if (r.status === 201) {
    log[id] = { requestedAt: new Date().toISOString(), purchased: o.PurchaseDate.slice(0, 10) };
    sent++;
    console.log('requested', id);
  } else {
    failed++;
    console.log('FAILED', id, r.status, (await r.text()).slice(0, 200));
  }
}

if (!DRY) fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
console.log(`${new Date().toISOString()} orders=${orders.length} ${DRY ? 'would_send' : 'sent'}=${sent} skipped=${skipped} failed=${failed}`);
