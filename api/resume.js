import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const db = createClient(process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY);

  const token = req.headers.authorization?.replace('Bearer ', '');
  const { data } = await db.auth.getUser(token);
  const user = data?.user;
  if (!user) return res.status(401).json({ error: 'Sign in first' });

  const { data: file, error } = await db.storage.from('resume')
    .createSignedUrl('cv.pdf', 3600, { download: 'Pari_Saraiya_CV.pdf' });
  if (error) return res.status(500).json({ error: 'Resume not found' });

  const since = new Date(Date.now() - 86400000).toISOString();
  const { count, error: dbError } = await db.from('resume_requests')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id).gte('created_at', since);
  if (dbError) return res.status(500).json({ error: 'Database problem' });

  if (!count) {
    const name = user.user_metadata?.full_name || 'there';
    try {
      const mail = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
      });
      await mail.sendMail({
        from: process.env.GMAIL_USER, to: user.email,
        subject: 'Thanks for your interest | Pari Saraiya',
        text: `Hi ${name},\n\nThank you for visiting my portfolio. You can download my resume here (link valid for 1 hour):\n${file.signedUrl}\n\nI'm happy to discuss data analyst opportunities. Just reply to this email.\n\nBest regards,\nPari Saraiya`,
      });
      await mail.sendMail({
        from: process.env.GMAIL_USER, to: process.env.GMAIL_USER,
        subject: 'New resume request', text: `${name} <${user.email}>`,
      });
      await db.from('resume_requests').insert({ user_id: user.id, email: user.email, name });
    } catch (err) {
      console.error('Email failed:', err);
    }
  }
  res.json({ url: file.signedUrl });
}
