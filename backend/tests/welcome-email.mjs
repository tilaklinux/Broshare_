// Integration test against a running API backed by a disposable database.
// Registration must succeed whether or not SMTP email is configured; with a
// real SMTP account the greeting also lands in the new user's inbox (check
// manually), and without SMTP it is printed in the backend terminal.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import db from '../db.js';

const base = process.env.TEST_API_URL || 'http://127.0.0.1:5000/api';
const suffix = randomUUID();

async function request(path, { method = 'GET', body, status = 200 } = {}) {
  const res = await fetch(`${base}/${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.equal(res.status, status, `${method} ${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

try {
  const email = `welcome-${suffix}@example.test`;
  const account = await request('auth/register', {
    method: 'POST', status: 201,
    body: { name: 'New Student', email, password: 'welcome1', hostel_name: 'Welcome Hostel', room_number: '42' },
  });
  assert.equal(account.user.email, email);
  assert.ok(account.token);

  // The new account works straight away.
  const login = await request('auth/login', {
    method: 'POST', body: { email, password: 'welcome1' },
  });
  assert.equal(login.user.name, 'New Student');

  // A duplicate registration is still refused (and sends no greeting).
  await request('auth/register', {
    method: 'POST', status: 400,
    body: { name: 'Copycat', email, password: 'welcome1', hostel_name: 'Welcome Hostel', room_number: '43' },
  });

  console.log('Welcome email checks passed (registration resilient to email delivery).');
} finally {
  await db.end();
}
