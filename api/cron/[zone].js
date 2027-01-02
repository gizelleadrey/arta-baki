const webpush = require('web-push');
const redis = require('../../lib/redis');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).end();
  const zone = req.query.zone;
  if (!['wib', 'wita', 'wit'].includes(zone)) return res.status(404).end();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const flat = (await redis('HGETALL', `push:${zone}`)) || [];
  const payload = JSON.stringify({ title: 'Arta Baki', body: 'Cek jatuh tempo, pesanan, dan anggaranmu hari ini.' });
  let sent = 0, removed = 0, failed = 0;
  for (let i = 0; i < flat.length; i += 100) {
    const jobs = [];
    for (let k = i; k < Math.min(i + 100, flat.length); k += 2) {
      jobs.push(webpush.sendNotification(JSON.parse(flat[k + 1]), payload, { TTL: 43200, urgency: 'high' })
        .then(() => { sent++; })
        .catch(async e => {
          if (e.statusCode === 404 || e.statusCode === 410) { removed++; await redis('HDEL', `push:${zone}`, flat[k]); }
          else failed++;
        }));
    }
    await Promise.all(jobs);
  }
  res.status(200).json({ zone, sent, removed, failed });
};
