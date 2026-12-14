import type { APIRoute } from 'astro';
import { checkAndAlertMetaBalance } from '../../../lib/metaBalanceAlert.mjs';

export const prerender = false;

export const ALL: APIRoute = async ({ request }) => {
  try {
    const url = new URL(request.url);
    const isTest = url.searchParams.get('test') === '1';
    const force = url.searchParams.get('force') === '1';
    const thresholdParam = url.searchParams.get('threshold');

    const result = await checkAndAlertMetaBalance({
      adAccountId: process.env.META_AD_ACCOUNT_ID || import.meta.env.META_AD_ACCOUNT_ID || '1045791637117525',
      metaAccessToken: process.env.META_ADS_ACCESS_TOKEN || import.meta.env.META_ADS_ACCESS_TOKEN,
      telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || import.meta.env.TELEGRAM_BOT_TOKEN,
      telegramChatId: process.env.TELEGRAM_CHAT_ID || import.meta.env.TELEGRAM_CHAT_ID,
      gmailUser: process.env.GMAIL_USER || import.meta.env.GMAIL_USER || 'sujatanutrilive@gmail.com',
      gmailAppPassword: process.env.GMAIL_APP_PASSWORD || import.meta.env.GMAIL_APP_PASSWORD,
      databaseUrl: process.env.DATABASE_URL || import.meta.env.DATABASE_URL,
      thresholdInr: thresholdParam ? Number(thresholdParam) : 500,
      isTest,
      force,
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('Meta Balance Alert Error:', err);
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Internal Server Error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
