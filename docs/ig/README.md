# Instagram daily posts for @celestwritings: handoff

Everything another chat needs to continue the daily posting schedule exactly as it ran from Nov 21 to Dec 1, 2026.

## How it works (nothing to set up, it already runs)
- **Repository:** `kingmed-rgb/eldest-daughter-lp`, branch `main` (the live site).
- **Poster:** `api/ig-post.js`. Vercel runs it every day at **23:00 UTC** (6pm New York in winter, 7pm in summer). The schedule is the `crons` entry in `vercel.json`: `{"path":"/api/ig-post","schedule":"0 23 * * *"}`.
- **What it posts:** it looks up today's date (New York) in `api/_lib/ig-queue.json`, publishes that image with that caption, and skips if the post is already on the account. If no entry has today's date, it posts nothing ("nothing queued for this date").
- **Images:** `images/ig/<YYYY-MM-DD>-v5.jpg`, served at `https://www.eldestdaughtercore.com/images/ig/<YYYY-MM-DD>-v5.jpg`. Instagram downloads the image from that public link, so **an image must be live on the site before its date**.
- **Keys:** `IG_ACCESS_TOKEN` and `IG_USER_ID` are set in Vercel (project `eldest-daughter`). Never paste or commit them.
- **The queue runs to 2026-12-21** (Dec 8–21 added on Dec 7). To continue: add entries for new dates + their images, then put them live (merge to `main`).

## To add posts
1. Write the post (rules below).
2. Render the card with `docs/ig/render.js` (Playwright, 1080 × 1350 JPEG), using `docs/ig/avatar.jpg`. Save it as `images/ig/<date>-v5.jpg`.
3. Add an entry to `api/_lib/ig-queue.json`:
   ```json
   {
     "date": "2026-12-08",
     "image": "/images/ig/2026-12-08-v5.jpg",
     "theme": "short theme name",
     "quote": "the card text exactly as it appears on the image",
     "card_words": 24,
     "caption_words": 120,
     "caption": "the long caption, ending with the CTA + hashtags below"
   }
   ```
4. Put it live (merge to `main`) **before** the first new date.
5. Check (posts nothing): `GET https://www.eldestdaughtercore.com/api/ig-post?token=<BACKFILL_TOKEN>&date=2026-12-08&dry=1`. The token is the owner's dashboard key; ask the owner, never commit it.

## The card (image)
- **Size:** 1080 × 1350, white background, tweet style: round avatar, **Anna Celestina** (bold) and **@celestwritings** (grey), then the text.
- **Font:** Inter (sans-serif), 62px, line height 1.3, dark text `#0f1419`. **Never change the design.** Vary the word count, not the look.
- **Length:** about 18–30 words on the card.

## The voice (what the owner asked for)
- Each post has **one clear theme**: a deeper, daily-life, late-night realization. It should be raw, punchy and highly relatable, not a few words mixed together.
- **Each card names the reader:** eldest daughter, older sister, the one who raised her siblings, the parentified one, the angry one, the responsible one.
- Content comes from the workbook's themes, rephrased for sharing ("that's me" and "amen" in the comments). **Don't repeat themes already posted** (list below).
- **Remove any post that's too small** and doesn't give anything.

## The caption (structure every post used)
1. **2–3 short paragraphs** expanding the card: the feeling, where it came from (childhood), why it isn't a personality flaw.
2. **One small thing to try** ("here's something to try: …").
3. **One closing line** of permission.
4. Then, always exactly:

```
btw, i finished my biggest project this year.

the eldest daughter healing workbook is finally out. link in bio 🤍

#oldestdaughter #siblings #traumatok #hyperindependence
```

- All lowercase, about 110–145 words before the CTA.
- **No medical claims or diagnoses.** Say "nervous system trained since childhood," never "you have PTSD."

## Already posted (don't repeat)
| date | theme | card words | caption words |
|---|---|---|---|
| 2026-11-21 | the late-night call | 29 | 136 |
| 2026-11-22 | the youngest got the parents you needed | 25 | 142 |
| 2026-11-23 | everyone calls her, nobody calls for her | 28 | 118 |
| 2026-11-24 | she knows everyone but herself | 26 | 126 |
| 2026-11-25 | hyper-independence in love | 23 | 133 |
| 2026-11-26 | crying in five-minute windows | 28 | 111 |
| 2026-11-27 | "you were such an easy child" | 30 | 118 |
| 2026-11-28 | asking for anything feels like too much | 26 | 116 |
| 2026-11-29 | rest that isn't rest | 18 | 120 |
| 2026-11-30 | money as love | 26 | 118 |
| 2026-12-01 | realizing it wasn't normal | 23 | 125 |
| 2026-12-08 | she doesn't know how she needs to be cared for | 28 | 140 |
| 2026-12-09 | loved or just useful | 28 | 129 |
| 2026-12-10 | reading the house before anyone speaks | 25 | 143 |
| 2026-12-11 | set a good example | 29 | 139 |
| 2026-12-12 | not the favorite, just the most dependable | 24 | 139 |
| 2026-12-13 | "so mature for her age" | 26 | 136 |
| 2026-12-14 | the bossy one | 26 | 143 |
| 2026-12-15 | mom's confidant too young | 27 | 140 |
| 2026-12-16 | choosing herself feels wrong | 28 | 143 |
| 2026-12-17 | second mom, not a sister | 28 | 132 |
| 2026-12-18 | her wins were just expected | 27 | 140 |
| 2026-12-19 | only okay when everyone is okay | 22 | 132 |
| 2026-12-20 | making the holidays magical for everyone | 28 | 137 |
| 2026-12-21 | "i already raised kids" | 28 | 140 |

## Themes that resonated (from 4,000 TikTok comments), good next topics
- "i don't even know how i need to be taken care of" (1,939 likes)
- "everyone's therapist but nobody's patient" (1,087)
- "how can i ask for help that won't come?" (583)
- "i confuse being loved with being useful" (340) / "if you're not useful, who are you" (327)
- "never the favorite. just a household accessory" (235)
- "i'm not the favorite, i'm just the most dependable" (176)
- "when i'm finally choosing to please myself, why does it feel so wrong?" (167)
- "you know who enters the room by the sound of their footsteps" (159)
- "mature for my age since 8" / "i thought it was a compliment, now it makes me sad" (140 / 124)
- "parentification debt": she can manage everyone's feelings except her own (the best-selling ad)

## Watch-outs
- **The daily run needs `CRON_SECRET` set in Vercel (production).** Vercel only sends `Authorization: Bearer <CRON_SECRET>` to the cron if that variable exists; without it `api/ig-post.js` answers 404 and nothing posts. On Dec 7 it was not set.
- `check=1` needs a date that has an entry (`&date=...`), otherwise it answers "nothing queued for this date" before checking the key.
- Test only with `dry=1` or `check=1`. A plain request on a date that has an entry **publishes for real**.
- Don't test right after a change: wait until the deploy is live, or the old version runs.
- If two chats edit the website, they can overwrite each other. Only one chat should change the site at a time.
