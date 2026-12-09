// Instagram posting calendar for the owner's HQ (/hq-7c4e, "posting"). Read-only. Served by api/admin.js (same private key).
//   GET /api/admin?view=ig -> the planned posts (ig-queue.json) and the account's recent posts, so the page can show
//   what went out, what is scheduled and what was missed. The posts are read with IG_ACCESS_TOKEN / IG_USER_ID.
const QUEUE = require('./ig-queue.json');
const API = 'https://graph.facebook.com/v21.0/';

module.exports = async (req, res) => {
  const queue = QUEUE.map((p) => ({ date: p.date, theme: p.theme, quote: p.quote, image: p.image, caption: p.caption, note: p.note || '' }));
  const media = [];
  let igError = '';
  try {
    const ig = (process.env.IG_USER_ID || '').trim(), token = (process.env.IG_ACCESS_TOKEN || '').trim();
    if (!ig || !token) throw new Error('instagram key not set');
    let url = API + ig + '/media?' + new URLSearchParams({ fields: 'caption,timestamp,permalink,media_type,thumbnail_url,media_url', limit: '50', access_token: token });
    for (let i = 0; i < 3 && url; i++) {
      const r = await fetch(url);
      const d = await r.json();
      if (!r.ok || d.error) throw new Error((d.error && d.error.message) || 'instagram request failed');
      media.push(...(d.data || []));
      url = d.paging && d.paging.next;
    }
  } catch (e) { igError = e.message; }
  return res.status(200).json({
    queue,
    media: media.map((m) => ({ time: m.timestamp, link: m.permalink, type: m.media_type, caption: (m.caption || '').slice(0, 400), thumb: m.thumbnail_url || m.media_url || '' })),
    ig_error: igError,
  });
};
