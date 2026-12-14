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
  const estHours = status.activeDailyBudgetInr > 0
    ? Math.max(0, Math.round((status.balanceInr / status.activeDailyBudgetInr) * 24))
    : null;
  const checkedAtIst = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const billingUrl = `https://adsmanager.facebook.com/adsmanager/manage/billing?act=${status.actId.replace(/^act_/, '')}`;

  const subject = isTest
    ? `[TEST] Meta Ads Balance Monitor Active | Balance ₹${balExact} (Alerts < ₹${thresholdInr})`
    : `ACTION REQUIRED: Meta Ads Balance ₹${balWhole} (< ₹${thresholdInr}) — Add ₹3,000 Now | Ads May Stop`;

  const preheader = isTest
    ? `Monitor test: Available balance is ₹${balExact} across ${status.activeAdsetCount} active adsets (₹${dailyFmt}/day).`
    : `Only ₹${balExact} remaining in ${status.accountName} at ₹${dailyFmt}/day spend. Top up ₹3,000 now to keep leads running.`;

  const accentHex = isTest ? '#047857' : '#b91c1c';
  const pillBg = isTest ? '#ecfdf5' : '#fef2f2';
  const pillBorder = isTest ? '#a7f3d0' : '#fecaca';
  const pillText = isTest ? 'MONITOR ACTIVE · TEST' : 'LOW BALANCE ALERT';
  const headline = isTest
    ? 'Meta Ads Balance Monitor is Live'
    : `Low Balance Alert: Only ₹${balExact} Left`;
  const subline = isTest
    ? `Automated hourly monitoring is active. You will receive an urgent alert here whenever prepaid balance drops below ₹${thresholdInr}.`
    : `Your Meta Ads prepaid balance has dropped below the ₹${thresholdInr} threshold. Active campaigns may pause${estHours !== null ? ` within ~${estHours} hours` : ' shortly'} without a top-up.`;

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: gmailUser, pass: gmailPass },
  });

  const info = await transporter.sendMail({
    from: `"Sujata Nutrilive Alerts" <${gmailUser}>`,
    to: gmailUser,
    subject,
    text: `${subject}\n\n${preheader}\n\nAvailable Balance: ₹${balExact}\nActive Daily Spend: ₹${dailyFmt}/day (${status.activeAdsetCount} active adsets)\nRecommended Top-Up: ₹3,000\nChecked At: ${checkedAtIst} IST\nMeta Billing: ${billingUrl}`,
    html: `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <span style="display:none!important;visibility:hidden;mso-hide:all;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
    ${preheader}
  </span>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.06);">
          <!-- Top Accent Bar -->
          <tr>
            <td style="height:4px;background-color:${accentHex};font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="padding:24px 28px 18px 28px;border-bottom:1px solid #f3f4f6;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#6b7280;">SUJATA NUTRILIVE</div>
                    <div style="font-size:15px;font-weight:700;color:#111827;margin-top:2px;">Meta Ads Billing Monitor</div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:${pillBg};border:1px solid ${pillBorder};color:${accentHex};font-size:11px;font-weight:700;letter-spacing:0.05em;">
                      ${pillText}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Hero Copy -->
          <tr>
            <td style="padding:24px 28px 8px 28px;">
              <h1 style="margin:0 0 8px 0;font-size:21px;line-height:1.3;font-weight:700;color:#111827;">
                ${headline}
              </h1>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#4b5563;">
                ${subline}
              </p>
            </td>
          </tr>

          <!-- 3-Column KPI Grid -->
          <tr>
            <td style="padding:18px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:8px 0;margin:0 -8px;">
                <tr>
                  <td width="34%" style="background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 12px;vertical-align:top;">
                    <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#6b7280;">Available Balance</div>
                    <div style="font-size:20px;font-weight:700;color:${accentHex};margin-top:4px;">₹${balExact}</div>
                  </td>
                  <td width="33%" style="background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 12px;vertical-align:top;">
                    <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#6b7280;">Daily Spend Rate</div>
                    <div style="font-size:20px;font-weight:700;color:#111827;margin-top:4px;">₹${dailyFmt}</div>
                    <div style="font-size:11px;color:#6b7280;margin-top:2px;">${status.activeAdsetCount} Active Adsets</div>
                  </td>
                  <td width="33%" style="background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 12px;vertical-align:top;">
                    <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#6b7280;">Est. Runway</div>
                    <div style="font-size:20px;font-weight:700;color:#111827;margin-top:4px;">${estHours !== null ? `~${estHours} hrs` : 'N/A'}</div>
                    <div style="font-size:11px;color:#6b7280;margin-top:2px;">Threshold &lt; ₹${thresholdInr}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Action Callout -->
          <tr>
            <td style="padding:0 28px 20px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${pillBg};border-left:3px solid ${accentHex};border-radius:6px;">
                <tr>
                  <td style="padding:12px 14px;font-size:13px;line-height:1.5;color:#1f2937;">
                    <strong>Recommended Action:</strong> Add <strong>₹3,000</strong> via UPI / Card in Meta Ads Billing so active lead-gen campaigns stay uninterrupted.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CTA Button -->
          <tr>
            <td style="padding:0 28px 24px 28px;">
              <a href="${billingUrl}" style="display:inline-block;background-color:#111827;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;">
                Open Meta Ads Billing &rarr;
              </a>
            </td>
          </tr>

          <!-- Account Details Table -->
          <tr>
            <td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:12px;color:#4b5563;line-height:1.8;">
                <tr>
                  <td style="color:#6b7280;">Account Name</td>
                  <td align="right" style="font-weight:600;color:#111827;">${status.accountName}</td>
                </tr>
                <tr>
                  <td style="color:#6b7280;">Account ID</td>
                  <td align="right" style="font-family:monospace;color:#111827;">${status.actId}</td>
                </tr>
                <tr>
                  <td style="color:#6b7280;">Billing Mode</td>
                  <td align="right" style="color:#111827;">Prepaid Funds (INR)</td>
                </tr>
                <tr>
                  <td style="color:#6b7280;">Checked At</td>
                  <td align="right" style="color:#111827;">${checkedAtIst} IST</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:14px 28px;background-color:#ffffff;border-top:1px solid #e5e7eb;font-size:11px;color:#9ca3af;text-align:center;">
              Automated 24/7 Meta Ads Monitor &middot; Sujata Nutrilive &middot; Office Alerts Only
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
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
