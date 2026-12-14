import fs from 'fs';
import { checkAndAlertMetaBalance } from '../src/lib/metaBalanceAlert.mjs';

if (fs.existsSync('.env')) {
  const envText = fs.readFileSync('.env', 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
}

const isTest = process.argv.includes('--test') || process.env.TEST_MODE === '1';
const force = process.argv.includes('--force');

const res = await checkAndAlertMetaBalance({
  adAccountId: process.env.META_AD_ACCOUNT_ID || '1045791637117525',
  metaAccessToken: process.env.META_ADS_ACCESS_TOKEN,
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID,
  gmailUser: process.env.GMAIL_USER || 'sujatanutrilive@gmail.com',
  gmailAppPassword: process.env.GMAIL_APP_PASSWORD,
  databaseUrl: process.env.DATABASE_URL,
  thresholdInr: Number(process.env.META_BALANCE_THRESHOLD_INR || 500),
  isTest,
  force,
});

console.log(JSON.stringify(res, null, 2));
