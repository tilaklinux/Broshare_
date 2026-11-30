import dotenv from 'dotenv';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Load backend/.env explicitly so SMTP settings are found no matter which
// folder the server was started from.
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '..', '.env') });

// Free email sending: configure any SMTP account in backend/.env, for
// example a Gmail account with an App Password
// (SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, SMTP_USER, SMTP_PASS).
// Without SMTP settings no email is sent; the reset link is printed in the
// backend terminal instead so the flow still works for local development.
// Email is optional: if the nodemailer package has not been installed yet
// (run `npm install` in backend/), the server must still start — sending
// just falls back to printing reset links in the terminal.
let nodemailer = null;
try {
  nodemailer = (await import('nodemailer')).default;
} catch {
  console.warn('[mail] nodemailer is not installed; email sending is disabled. Run "npm install" in backend/.');
}

const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;

function buildTransporter(port) {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    // Force IPv4: on networks without IPv6 routing, connecting to Gmail
    // over IPv6 hangs until it times out.
    family: 4,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
}

let transporter = null;
if (nodemailer && process.env.SMTP_HOST) {
  console.log(`[mail] SMTP configured: ${process.env.SMTP_HOST}:${SMTP_PORT} as ${process.env.SMTP_USER || '(no user)'}`);
  transporter = buildTransporter(SMTP_PORT);
} else if (nodemailer) {
  console.log('[mail] SMTP not configured (SMTP_HOST missing from backend/.env); reset links will be printed in this terminal.');
}

// Send with one fallback: many college/ISP networks block one of the two
// submission ports, so if the configured port (465) cannot even connect,
// retry on the other one (587, and vice versa).
async function deliver(mailOptions) {
  try {
    return await transporter.sendMail(mailOptions);
  } catch (err) {
    const connectionFailed = ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS'].includes(err.code);
    if (!connectionFailed) throw err;
    const alternatePort = SMTP_PORT === 465 ? 587 : 465;
    console.warn(`[mail] Could not connect on port ${SMTP_PORT} (${err.code}). Retrying on port ${alternatePort}…`);
    return buildTransporter(alternatePort).sendMail(mailOptions);
  }
}

export function isMailConfigured() {
  return Boolean(transporter);
}

// Sends a simple test email so you can verify your SMTP settings with
// `npm run test-email -- you@example.com` in backend/.
export async function sendTestEmail(to) {
  if (!transporter) return { delivered: false };
  await deliver({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: 'Broshare email test',
    text: 'Your Broshare SMTP settings are working. Password reset emails will be sent from this address.',
    html: '<div style="font-family: Arial, sans-serif;"><h2 style="color:#059669;">Broshare email test</h2><p>Your SMTP settings are working. Password reset emails will be sent from this address.</p></div>',
  });
  return { delivered: true };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// Greeting sent after a successful signup. Never blocks or fails the
// registration: without SMTP it is printed in the backend terminal.
export async function sendWelcomeEmail(name, to) {
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  if (!transporter) {
    console.log('\n================ Broshare welcome email ================');
    console.log(`No SMTP configured, so no email was sent.`);
    console.log(`Welcome email for ${name} <${to}>: "Welcome to Broshare, ${name}!"`);
    console.log(`Get started: ${frontend}`);
    console.log('========================================================\n');
    return { delivered: false };
  }

  await deliver({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: `Welcome to Broshare, ${name}!`,
    text: [
      `Hi ${name},`,
      '',
      'Welcome to Broshare — the hostel barter marketplace!',
      '',
      'Here is what you can do now:',
      '- Post an item you no longer need (Post Item)',
      '- Propose a barter: offer your item, cash, or request something for free',
      '- Message other students and track your offers in Trades',
      '',
      `Start exploring: ${frontend}`,
      '',
      'Happy bartering!',
      'The Broshare team',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color:#059669;">Welcome to Broshare, ${escapeHtml(name)}! 🎉</h2>
        <p>Hi ${escapeHtml(name)}, thanks for joining the hostel barter marketplace.</p>
        <p>Here is what you can do now:</p>
        <ul>
          <li>Post an item you no longer need</li>
          <li>Propose a barter — offer your item, cash, or request something for free</li>
          <li>Message other students and track your offers in Trades</li>
        </ul>
        <p><a href="${frontend}" style="display:inline-block;background:#059669;color:#ffffff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold;">Start exploring</a></p>
        <p style="color:#555;">Happy bartering!<br/>The Broshare team</p>
      </div>`,
  });
  return { delivered: true };
}

export async function sendPasswordResetEmail(to, resetLink) {
  if (!transporter) {
    console.log('\n================ Broshare password reset ================');
    console.log(`No SMTP configured, so no email was sent.`);
    console.log(`Reset link for ${to} (valid 30 minutes):`);
    console.log(resetLink);
    console.log('==========================================================\n');
    return { delivered: false };
  }

  await deliver({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: 'Reset your Broshare password',
    text: [
      'You asked to reset your Broshare password.',
      '',
      `Open this link within 30 minutes to choose a new password:`,
      resetLink,
      '',
      'If you did not request this, you can ignore this email. Your password will not change.',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color:#059669;">Broshare password reset</h2>
        <p>You asked to reset your Broshare password.</p>
        <p><a href="${resetLink}" style="display:inline-block;background:#059669;color:#ffffff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold;">Reset my password</a></p>
        <p style="color:#555;">This link expires in 30 minutes. If the button does not work, paste this address into your browser:</p>
        <p style="word-break:break-all;color:#059669;">${resetLink}</p>
        <p style="color:#555;">If you did not request this, you can ignore this email. Your password will not change.</p>
      </div>`,
  });
  return { delivered: true };
}
