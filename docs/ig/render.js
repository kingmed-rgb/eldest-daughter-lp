const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const posts = JSON.parse(fs.readFileSync('posts.json', 'utf8'));
  const av = 'data:image/jpeg;base64,' + fs.readFileSync('avatar.jpg').toString('base64');
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  fs.mkdirSync('out', { recursive: true });
  for (let i = 0; i < posts.length; i++) {
    const q = posts[i].quote.replace(/&/g,'&amp;').replace(/</g,'&lt;'); const fs_ = '62px;line-height:1.3;letter-spacing:-1px';
    await p.setContent(`<html><body style="margin:0"><div style="width:1080px;height:1350px;background:#fff;display:flex;align-items:center;font-family:Inter,'Inter Display',sans-serif;color:#0f1419">
      <div style="padding:0 88px">
        <div style="display:flex;align-items:center;gap:26px;margin-bottom:56px">
          <img src="${av}" style="width:132px;height:132px;border-radius:50%;object-fit:cover">
          <div><div style="font-size:46px;font-weight:700;letter-spacing:-0.5px">Anna Celestina</div><div style="font-size:40px;color:#536471;margin-top:4px">@celestwritings</div></div>
        </div>
        <div style="font-size:${fs_};white-space:pre-line;max-width:904px;text-wrap:pretty;font-weight:400">${q}</div>
      </div></div></body></html>`);
    await p.waitForTimeout(150);
    await p.screenshot({ path: `out/post-${String(i + 1).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 92 });
  }
  await b.close();
})();
