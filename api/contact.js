import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const clean = (v, max) => String(v || '').trim().slice(0, max);
  const b = req.body || {};
  const row = {
    name: clean(b.name, 100), email: clean(b.email, 200).toLowerCase(),
    subject: clean(b.subject, 150), message: clean(b.message, 3000),
  };
  if (!row.name || !row.subject || !row.message || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(row.email))
    return res.status(400).json({ error: 'Please fill in all fields' });

  const db = createClient(process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY);

  // spam limit: 20 messages per hour in total
  const hourAgo = new Date(Date.now() - 3600000).toISOString();
  const total = await db.from('contact_messages')
    .select('*', { count: 'exact', head: true }).gte('created_at', hourAgo);
  if (total.error) return res.status(500).json({ error: 'Database problem' });
  if (total.count >= 20) return res.status(429).json({ error: 'Too many messages' });

  // one auto-reply per email address per day
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const seen = await db.from('contact_messages')
    .select('*', { count: 'exact', head: true }).eq('email', row.email).gte('created_at', dayAgo);

  const { error } = await db.from('contact_messages').insert(row);
  if (error) return res.status(500).json({ error: 'Could not save' });

  try {
    const mail = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });
    await mail.sendMail({
      from: process.env.GMAIL_USER, to: process.env.GMAIL_USER, replyTo: row.email,
      subject: `Portfolio enquiry: ${row.subject}`,
      text: `From: ${row.name} <${row.email}>\n\n${row.message}`,
    });
    if (!seen.count) await mail.sendMail({
      from: process.env.GMAIL_USER, to: row.email,
      subject: 'Thanks for your message | Pari Saraiya',
      text: 'Hello,\n\nThank you for reaching out. I have received your message and will reply as soon as I can.\n\nBest regards,\nPari Saraiya',
    });
  } catch (err) {
    console.error('Email failed:', err);
  }
  res.json({ ok: true });
}
