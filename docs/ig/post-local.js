// Posts a queued @celestwritings post from this Mac, the same way api/ig-post.js does on Vercel.
// Uses the never-expiring page token in ~/.config/instagram/celest-page-token if present, else the user token in
// ~/.config/instagram/token (never printed).
//   node docs/ig/post-local.js check                 token works? which account? posts nothing
//   node docs/ig/post-local.js dry  2026-12-08       shows what would be posted, posts nothing
//   node docs/ig/post-local.js post 2026-12-08       publishes for real (skips if already on the account)
// The image must already be live at https://www.eldestdaughtercore.com/images/ig/<date>-v5.jpg:
// Instagram downloads it from there. The Vercel cron posts the same queue at 23:00 UTC; both skip a post
// that is already on the account, so don't run "post" at the exact moment the cron runs.
const fs = require('fs'), os = require('os'), path = require('path');
const QUEUE = require('../../api/_lib/ig-queue.json');
const SITE = 'https://www.eldestdaughtercore.com', API = 'https://graph.facebook.com/v21.0/', USERNAME = 'celestwritings';
const DIR = path.join(os.homedir(), '.config/instagram'), PAGE = fs.existsSync(path.join(DIR, 'celest-page-token'));
const TOKEN = fs.readFileSync(path.join(DIR, PAGE ? 'celest-page-token' : 'token'), 'utf8').trim();

async function graph(p, params = {}, method = 'GET') {
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const res = await fetch(API + p + (method === 'GET' ? '?' + body : ''), method === 'GET' ? {} : { method, body });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error((data.error && data.error.message) || 'Instagram request failed');
  return data;
}
async function igUser() {
  if (PAGE) {
    const me = await graph('me', { fields: 'instagram_business_account{id,username}' });
    const a = me.instagram_business_account;
    if (!a || a.username !== USERNAME) throw new Error('the page token is not for @' + USERNAME);
    return a.id;
  }
  const pages = await graph('me/accounts', { fields: 'instagram_business_account{id,username}' });
  const ig = (pages.data || []).map((p) => p.instagram_business_account).find((a) => a && a.username === USERNAME);
  if (!ig) throw new Error('@' + USERNAME + ' is not reachable with this token');
  return ig.id;
}
const nyDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

(async () => {
  const [mode = 'check', date = nyDate()] = process.argv.slice(2);
  if (!['check', 'dry', 'post'].includes(mode) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('usage: check | dry <date> | post <date>');
  const post = QUEUE.find((p) => p.date === date);
  const imageUrl = post && SITE + post.image;
  if (mode === 'check') {
    const ig = await igUser(); const me = await graph(ig, { fields: 'username,media_count' });
    const last = QUEUE[QUEUE.length - 1].date;
    return console.log(JSON.stringify({ token_ok: true, account: me.username, posts: me.media_count, queued_until: last }));
  }
  if (!post) return console.log(JSON.stringify({ date, posted: false, reason: 'nothing queued for this date' }));
  const img = await fetch(imageUrl, { method: 'HEAD' });
  if (mode === 'dry') return console.log(JSON.stringify({ date, dry: true, image_url: imageUrl, image_live: img.ok, caption: post.caption }, null, 1));
  if (!img.ok) throw new Error('image is not live yet: ' + imageUrl);

  const ig = await igUser();
  const recent = await graph(ig + '/media', { fields: 'caption,permalink', limit: 10 });
  const firstLine = post.caption.split('\n')[0].slice(0, 60);
  const dup = (recent.data || []).find((m) => (m.caption || '').startsWith(firstLine));
  if (dup) return console.log(JSON.stringify({ date, posted: false, reason: 'already on instagram', permalink: dup.permalink }));
  const container = await graph(ig + '/media', { image_url: imageUrl, caption: post.caption }, 'POST');
  for (let i = 0; i < 15; i++) {
    const st = await graph(container.id, { fields: 'status_code' });
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('instagram could not process the image: ' + st.status_code);
    await new Promise((r) => setTimeout(r, 2000));
  }
  const published = await graph(ig + '/media_publish', { creation_id: container.id }, 'POST');
  const info = await graph(published.id, { fields: 'permalink' }).catch(() => ({}));
  console.log(JSON.stringify({ date, posted: true, id: published.id, permalink: info.permalink }));
})().catch((e) => { console.error('error: ' + e.message); process.exit(1); });
