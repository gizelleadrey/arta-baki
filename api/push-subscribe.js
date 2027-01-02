const crypto = require('crypto');
const redis = require('../lib/redis');
const ZONES = ['wib', 'wita', 'wit'];
// Hanya layanan push resmi, agar server tidak bisa disuruh mengirim ke alamat sembarang
const HOSTS = /(^fcm\.googleapis\.com$|\.push\.services\.mozilla\.com$|\.notify\.windows\.com$|(^|\.)push\.apple\.com$)/;

module.exports = async (req, res) => {
  if (!['POST', 'DELETE'].includes(req.method)) return res.status(405).end();
  try {
    const { subscription: s, offset } = req.body || {};
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:' || !HOSTS.test(u.hostname) || s.endpoint.length > 1000) return res.status(400).json({ error: 'Langganan tidak valid' });
    const id = crypto.createHash('sha256').update(s.endpoint).digest('hex');
    for (const z of ZONES) await redis('HDEL', `push:${z}`, id);
    if (req.method === 'POST') {
      const { p256dh, auth } = s.keys || {};
      if (!p256dh || !auth || p256dh.length > 200 || auth.length > 100) return res.status(400).json({ error: 'Kunci tidak valid' });
      const zone = offset === 540 ? 'wit' : offset === 480 ? 'wita' : 'wib';
      if (await redis('HLEN', `push:${zone}`) >= 5000) return res.status(503).json({ error: 'Kuota penuh' });
      await redis('HSET', `push:${zone}`, id, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh, auth } }));
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'Gagal menyimpan langganan' });
  }
};
