import nodemailer from 'nodemailer';
import { connect } from '@tidbcloud/serverless';

const DEFAULT_AD_ACCOUNT_ID = '1045791637117525';
const DEFAULT_THRESHOLD_INR = 500;
const COOLDOWN_HOURS = 6;
const CRITICAL_INR = 150;

/**
 * Parses INR amount from Meta's display_string (e.g. "Available balance (₹3,315.84 INR)").
 */
export function parseInrBalance(displayString) {
  if (!displayString) return null;
  const match = String(displayString).match(/₹\s*([\d,]+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}

/**
 * Fetches live Meta prepaid balance and active adsets daily budget sum (INR).
 */
export async function fetchMetaAccountStatus(adAccountId, accessToken) {
  const actId = String(adAccountId || DEFAULT_AD_ACCOUNT_ID).startsWith('act_')
    ? String(adAccountId || DEFAULT_AD_ACCOUNT_ID)
    : `act_${adAccountId || DEFAULT_AD_ACCOUNT_ID}`;

  const acctUrl = `https://graph.facebook.com/v21.0/${actId}?fields=id,name,currency,account_status,is_prepay_account,funding_source_details&access_token=${encodeURIComponent(accessToken)}`;
  const acct = await fetch(acctUrl).then((r) => r.json());
  if (acct.error) {
    throw new Error(`Meta account fetch error: ${acct.error.message}`);
  }

  const displayString = acct.funding_source_details?.display_string || '';
  const balanceInr = parseInrBalance(displayString);
  if (balanceInr === null) {
    throw new Error(`Could not parse INR balance from "${displayString}"`);
  }

  const adsetsUrl = `https://graph.facebook.com/v21.0/${actId}/adsets?fields=daily_budget,effective_status&filtering=${encodeURIComponent(JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }]))}&limit=50&access_token=${encodeURIComponent(accessToken)}`;
  const adsetsRes = await fetch(adsetsUrl).then((r) => r.json());
  const activeAdsets = adsetsRes.data || [];
  const activeDailyBudgetInr = activeAdsets.reduce(
    (sum, a) => sum + (Number(a.daily_budget || 0) / 100),
    0
  );

  return {
    actId,
    accountName: acct.name || 'Sujata Nutrilive Meta Ads',
    accountStatus: acct.account_status,
    isPrepay: Boolean(acct.is_prepay_account),
    displayString,
    balanceInr,
    activeAdsetCount: activeAdsets.length,
    activeDailyBudgetInr,
  };
}

/**
 * Ensures cooldown state table exists in TiDB.
 */
async function ensureAlertTable(conn) {
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS meta_balance_alerts (
      account_id VARCHAR(64) PRIMARY KEY,
      last_alert_at DATETIME NULL,
      last_alert_balance DECIMAL(10,2) NULL,
      active_alert TINYINT(1) NOT NULL DEFAULT 0,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
}

/**
 * Ensures cooldown state row exists in TiDB and decides whether an alert should fire.
 */
async function getAndCheckCooldown(dbUrl, actId, balanceInr, force) {
  if (!dbUrl || force) return { shouldNotify: true, conn: null };

  const conn = connect({ url: dbUrl });
  await ensureAlertTable(conn);

  const rows = await conn.execute(
    'SELECT last_alert_at, last_alert_balance, active_alert, TIMESTAMPDIFF(MINUTE, last_alert_at, NOW()) AS mins_since FROM meta_balance_alerts WHERE account_id = ?',
    [actId]
  );

  if (rows.length === 0) return { shouldNotify: true, conn };

  const row = rows[0];
  if (!row.active_alert || row.mins_since === null) return { shouldNotify: true, conn };

  const crossedCritical = balanceInr < CRITICAL_INR && Number(row.last_alert_balance ?? 9999) >= CRITICAL_INR;
  if (crossedCritical) return { shouldNotify: true, conn };

  const cooldownMins = COOLDOWN_HOURS * 60;
  return { shouldNotify: Number(row.mins_since) >= cooldownMins, conn };
}

async function markAlertState(dbUrl, actId, active, balanceInr) {
  if (!dbUrl) return;
  const conn = connect({ url: dbUrl });
  await ensureAlertTable(conn);
  if (active) {
    await conn.execute(
      `INSERT INTO meta_balance_alerts (account_id, last_alert_at, last_alert_balance, active_alert)
       VALUES (?, NOW(), ?, 1)
       ON DUPLICATE KEY UPDATE
         last_alert_at = NOW(),
         last_alert_balance = VALUES(last_alert_balance),
         active_alert = 1`,
      [actId, balanceInr]
    );
  } else {
    await conn.execute(
      `INSERT INTO meta_balance_alerts (account_id, last_alert_at, last_alert_balance, active_alert)
       VALUES (?, NULL, ?, 0)
       ON DUPLICATE KEY UPDATE active_alert = 0`,
      [actId, balanceInr]
    );
  }
}

/**
 * Sends Telegram alert message to office chat.
 */
async function sendTelegramAlert({ botToken, chatId, status, thresholdInr, isTest }) {
  if (!botToken || !chatId) return { sent: false, reason: 'Missing Telegram credentials' };

  const balFmt = status.balanceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dailyFmt = status.activeDailyBudgetInr.toLocaleString('en-IN');
  const estHours = status.activeDailyBudgetInr > 0
    ? Math.max(0, Math.round((status.balanceInr / status.activeDailyBudgetInr) * 24))
    : null;

  const billingUrl = `https://adsmanager.facebook.com/adsmanager/manage/billing?act=${status.actId.replace(/^act_/, '')}`;
  const header = isTest
    ? `✅ *[TEST ALERT — सिस्टीम चालू झाली]*\n🚨 *META ADS LOW BALANCE ALERT*`
    : `🚨 *URGENT: META ADS LOW BALANCE ALERT!*`;

  const text =
    `${header}\n\n` +
    `💰 *सध्याची शिल्लक:* ₹${balFmt} ${isTest ? `(Live — Alert मर्यादा < ₹${thresholdInr})` : `(₹${thresholdInr} खाली आली आहे!)`}\n` +
    `📊 *चालू Adsets (${status.activeAdsetCount}):* ₹${dailyFmt}/day` +
    (estHours !== null ? ` (~${estHours} तास पुरेल)` : '') + `\n` +
    `👉 *कृती:* ताबडतोब *₹3,000 Add करा* जेणेकरून सर्व लीड्स व अॅड्स चालू राहतील.\n\n` +
    `💳 [Meta Billing उघडा](${billingUrl})`;

  const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
    }),
  }).then((r) => r.json());

  if (!resp.ok) {
    throw new Error(`Telegram send failed: ${resp.description || JSON.stringify(resp)}`);
  }
  return { sent: true, messageId: resp.result?.message_id };
}

/**
 * Sends Office Gmail alert whose Subject & Preheader explain everything without opening the email.
 */
async function sendOfficeEmailAlert({ gmailUser, gmailPass, status, thresholdInr, isTest }) {
  if (!gmailUser || !gmailPass) return { sent: false, reason: 'Missing Gmail credentials' };

  const balWhole = Math.round(status.balanceInr).toLocaleString('en-IN');
  const balExact = status.balanceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dailyFmt = status.activeDailyBudgetInr.toLocaleString('en-IN');
  const billingUrl = `https://adsmanager.facebook.com/adsmanager/manage/billing?act=${status.actId.replace(/^act_/, '')}`;

  const subject = isTest
    ? `✅ [TEST] META ADS ALERT ACTIVE | Balance ₹${balExact} (Will Alert < ₹${thresholdInr} to Add ₹3,000)`
    : `🚨 META ADS LOW BALANCE: Only ₹${balWhole} Left (< ₹${thresholdInr}) — Add ₹3,000 Now | Ads May Stop!`;

  const preheader = isTest
    ? `Test alert: You will get this urgent alert whenever Meta Ads balance drops below ₹${thresholdInr}.`
    : `Sujata Nutrilive Meta Ads (${status.actId}) has only ₹${balExact} left against ₹${dailyFmt}/day spend. Add ₹3,000 immediately to avoid ad pause.`;

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: gmailUser, pass: gmailPass },
  });

  const info = await transporter.sendMail({
    from: `"Sujata Meta Ads Alert" <${gmailUser}>`,
    to: gmailUser, // Strictly Office Gmail only
    subject,
    text: `${subject}\n\n${preheader}\n\nAvailable Balance: ₹${balExact}\nActive Daily Budget: ₹${dailyFmt}/day (${status.activeAdsetCount} adsets)\nBilling Link: ${billingUrl}`,
    html: `
      <span style="display:none!important;visibility:hidden;mso-hide:all;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
        ${preheader}
      </span>
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: auto; border: 2px solid ${isTest ? '#16a34a' : '#dc2626'}; border-radius: 10px; overflow: hidden;">
        <div style="background: ${isTest ? '#166534' : '#b91c1c'}; color: #ffffff; padding: 16px 20px;">
          <h2 style="margin: 0; font-size: 18px;">
            ${isTest ? '✅ TEST ALERT: Meta Ads Balance Monitor Active' : `🚨 URGENT: Meta Ads Balance Below ₹${thresholdInr}!`}
          </h2>
        </div>
        <div style="padding: 20px; background: #ffffff; color: #111827;">
          <p style="font-size: 15px; margin-top: 0;">
            <b>Ad Account:</b> ${status.accountName} (<code>${status.actId}</code>)
          </p>
          <div style="background: ${isTest ? '#f0fdf4' : '#fef2f2'}; border-left: 4px solid ${isTest ? '#16a34a' : '#dc2626'}; padding: 12px 16px; margin: 14px 0;">
            <p style="margin: 4px 0; font-size: 18px;">💰 <b>Available Balance:</b> ₹${balExact}</p>
            <p style="margin: 4px 0;">⚠️ <b>Alert Threshold:</b> &lt; ₹${thresholdInr}</p>
            <p style="margin: 4px 0;">📊 <b>Active Spend Rate (${status.activeAdsetCount} Active Adsets):</b> ₹${dailyFmt}/day</p>
          </div>
          <p style="font-size: 15px; font-weight: 600; color: #b91c1c;">
            👉 Action Required: Add ₹3,000 immediately so campaigns and leads do not stop.
          </p>
          <p style="margin: 20px 0;">
            <a href="${billingUrl}" style="display: inline-block; background: #166534; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 6px; font-weight: 600;">
              💳 Open Meta Billing &amp; Add ₹3,000
            </a>
          </p>
          <p style="font-size: 12px; color: #6b7280; margin-bottom: 0;">
            Automated 24/7 Meta Ads Monitor — Sujata Nutrilive Office Alert
          </p>
        </div>
      </div>
    `,
  });

  return { sent: true, to: gmailUser, messageId: info.messageId, subject };
}

/**
 * Checks live Meta Ads balance and sends Telegram + Office Gmail alerts if below threshold (or testMode).
 */
export async function checkAndAlertMetaBalance(config = {}) {
  const thresholdInr = Number(config.thresholdInr || DEFAULT_THRESHOLD_INR);
  const isTest = Boolean(config.isTest);
  const force = Boolean(config.force || isTest);

  const status = await fetchMetaAccountStatus(
    config.adAccountId || DEFAULT_AD_ACCOUNT_ID,
    config.metaAccessToken
  );

  const isLow = status.balanceInr < thresholdInr;

  if (!isLow && !isTest) {
    await markAlertState(config.databaseUrl, status.actId, false, status.balanceInr);
    return {
      ok: true,
      alertTriggered: false,
      reason: `Balance ₹${status.balanceInr.toFixed(2)} is >= ₹${thresholdInr}`,
      status,
    };
  }

  const { shouldNotify } = await getAndCheckCooldown(
    config.databaseUrl,
    status.actId,
    status.balanceInr,
    force
  );

  if (!shouldNotify) {
    return {
      ok: true,
      alertTriggered: false,
      reason: `Low balance (₹${status.balanceInr.toFixed(2)}), waiting ${COOLDOWN_HOURS}h reminder cooldown`,
      status,
    };
  }

  const [tgSettled, mailSettled] = await Promise.allSettled([
    sendTelegramAlert({
      botToken: config.telegramBotToken,
      chatId: config.telegramChatId,
      status,
      thresholdInr,
      isTest,
    }),
    sendOfficeEmailAlert({
      gmailUser: config.gmailUser,
      gmailPass: config.gmailAppPassword,
      status,
      thresholdInr,
      isTest,
    }),
  ]);

  const telegram = tgSettled.status === 'fulfilled'
    ? tgSettled.value
    : { sent: false, error: tgSettled.reason?.message || 'Telegram failed' };
  const email = mailSettled.status === 'fulfilled'
    ? mailSettled.value
    : { sent: false, error: mailSettled.reason?.message || 'Email failed' };

  if (!telegram.sent && !email.sent) {
    throw new Error(`All alert channels failed: Telegram(${telegram.error}), Email(${email.error})`);
  }

  if (!isTest) {
    await markAlertState(config.databaseUrl, status.actId, true, status.balanceInr);
  }

  return {
    ok: true,
    alertTriggered: true,
    isTest,
    status,
    telegram,
    email,
  };
}
