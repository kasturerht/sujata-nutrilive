// scripts/seo/indexnow-submit.mjs
// Tells Bing (and through it ChatGPT search / Copilot) about new or changed URLs.
//  1. IndexNow (api.indexnow.org) with the hosted key file /indexnow-key.txt
//  2. Bing Webmaster API SubmitUrlBatch (BING_WEBMASTER_API_KEY in .env), within the daily quota
// Usage:
//   node scripts/seo/indexnow-submit.mjs                 -> every URL in the live sitemap
//   node scripts/seo/indexnow-submit.mjs /learn/a /product/b   -> only these paths
//   add --dry-run to print without sending
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './lib/google.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = loadEnv(path.join(ROOT, '.env'));
const SITE = 'https://www.sujatanutrilive.com';
const KEY = 'sujatanutrilive2026indexer';
const KEY_LOCATION = `${SITE}/indexnow-key.txt`;
const BING = 'https://ssl.bing.com/webmaster/api.svc/json';
const DRY = process.argv.includes('--dry-run');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));

async function sitemapUrls() {
  const idx = await (await fetch(`${SITE}/sitemap-index.xml`)).text();
  const maps = [...idx.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const urls = [];
  for (const m of maps) urls.push(...[...(await (await fetch(m)).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((x) => x[1]));
  return [...new Set(urls)];
}

const urls = args.length ? args.map((p) => (p.startsWith('http') ? p : SITE + (p.startsWith('/') ? p : '/' + p))) : await sitemapUrls();
if (!urls.length) throw new Error('No URLs to submit');

// The key file must be live, or IndexNow rejects the batch (403).
const keyLive = (await (await fetch(KEY_LOCATION)).text()).trim() === KEY;
if (!keyLive) throw new Error(`Key file ${KEY_LOCATION} does not return the key`);

console.log(`${urls.length} URL(s)${DRY ? ' (dry run)' : ''}`);
if (DRY) { urls.forEach((u) => console.log(' ', u)); process.exit(0); }

const ix = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'www.sujatanutrilive.com', key: KEY, keyLocation: KEY_LOCATION, urlList: urls }),
});
console.log('IndexNow:', ix.status, ix.status === 200 || ix.status === 202 ? 'accepted' : (await ix.text()).slice(0, 200));

const apikey = env.BING_WEBMASTER_API_KEY;
if (!apikey) { console.log('Bing API: skipped (no BING_WEBMASTER_API_KEY)'); process.exit(0); }
const q = await (await fetch(`${BING}/GetUrlSubmissionQuota?siteUrl=${encodeURIComponent(SITE + '/')}&apikey=${apikey}`)).json();
const daily = q?.d?.DailyQuota ?? 0;
const batch = urls.slice(0, Math.min(daily, 500));
if (!batch.length) { console.log('Bing API: daily quota used up'); process.exit(0); }
const b = await fetch(`${BING}/SubmitUrlBatch?apikey=${apikey}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ siteUrl: SITE + '/', urlList: batch }),
});
console.log('Bing SubmitUrlBatch:', b.status, b.ok ? `${batch.length} submitted (daily quota was ${daily})` : (await b.text()).slice(0, 200));
