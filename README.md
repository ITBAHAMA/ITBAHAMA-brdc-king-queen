# BRDC King & Queen

Voting site for the BRDC Year-End Party 2026. Guests vote for one **King** and one **Queen of the Night** from their phones. Organizers manage nominees, watch a live count, and reveal the winners on every screen at once.

## Links

| Page | For | URL |
| --- | --- | --- |
| Voter page | Everyone at the party | https://itbahama.github.io/ITBAHAMA-brdc-king-queen/ |
| Organizer page | Admins with the PIN | https://itbahama.github.io/ITBAHAMA-brdc-king-queen/admin.html |

Guests don't need an account. The organizer page asks for the **admin PIN**. Ask the IT team for it; it is not stored in this repo.

## How voting works

- **Tap any nominee** to open their profile with a large photo. Swipe or use the arrows to browse the category. While voting is open, **Pick for King/Queen** in the profile adds them to the ballot, then **Cast ballot** at the bottom sends it.
- **King / Queen tabs and search on phones.** The ballot shows one category at a time with pinned tabs and a search box (ignores accents). After picking a King, it switches to the Queen tab automatically. On wider screens both columns show side by side with the search box.
- **Comments.** Below the Pick button in each profile, guests can leave a short comment (up to 200 characters, name optional). Each phone gets one comment per nominee and can edit or delete it. Cards show a speech-bubble count, and comment lists refresh every 10 s while a profile is open.
- **One vote per phone.** Each browser gets a random device ID on first visit, and the database accepts one ballot per ID. Someone could vote again from a second browser or a private window, so it's meant for a friendly party vote, not a secure election.
- **Nobody sees the count until the reveal.** Guests only see their own pick. The live count is on the organizer page only.
- **Everything updates by itself.** Phones check a tiny status call every few seconds (every 3 s while voting is closed and the reveal is coming, 6 s while open) and pause while the phone is locked or the tab is in the background. When an organizer opens voting or reveals winners, every open voter page updates within a few seconds.
- **Light on data.** Nominee photos download once and are kept on the phone; they only download again if the photo changes. A status check with no changes is a few bytes. This keeps the party well inside the Supabase free plan's shared monthly data allowance.

## Organizer page

1. Unlock with the admin PIN.
2. **Nominees:** enter the name and pick King or Queen. **Take photo** opens the phone camera; the photo is resized and saved with the nominee. Use **Retake** or **Add photo** on an existing nominee to change it.
   - **Add many at once:** paste a list of Kings and a list of Queens (one name per line), or upload a Notepad .txt file into each box (button or drag-and-drop; plain and "Unicode" Notepad files both work). Names already on the list are skipped; any that fail stay in the boxes to retry.
   - **Remove all nominees** (above the nominee list) clears every nominee and photo after a confirmation step.
3. **Open voting** (needs at least one King and one Queen).
4. **Present on screen** opens the full-screen projector view with glowing particles. Its control bar (move the mouse to show it; it hides itself) steps through **Open voting → Close voting → Reveal winners**, each needing a second tap to confirm. **Reveal winners** plays the reveal: a build-up line, then the King and the Queen unveiled one after the other with a gold flash, light rays, a falling crown and spark bursts, ending in falling gold glitter. **Replay reveal** plays it again. Once the winners are on screen, guests' comments pop up as speech bubbles beside them (King's on the left, Queen's on the right), one at a time, and new comments appear within about 20 seconds. Needs a screen at least about 1280 px wide.
5. **Close voting**, then **Reveal winners**. Ties are shown as ties.
6. **Guest comments** lists the newest comments. **Remove** deletes one, **Delete all comments** clears them, and **Turn comments off** stops new posts (guests can still read).
7. **Reset all ballots** clears test votes before the party (nominees stay).
8. **Change PIN** under Admin PIN. Other organizers are asked for the new PIN on their next action.

After 10 wrong PINs within 5 minutes from the same connection, that connection is blocked for 5 minutes. Other organizers on other connections are not affected. If 300 wrong PINs arrive from anywhere within 5 minutes, unlocking pauses for everyone until it slows down.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Voter page |
| `admin.html` | Organizer page |
| `css/style.css` | Shared styles (BAHAMA green, black and crown gold) |
| `js/config.js` | Supabase URL, public anon key and default event name |
| `js/common.js` | Shared helpers, live data loading, photo resizing |
| `js/vote.js` | Voter page logic |
| `js/dots.js` | 60–80 floating dots behind the voter page hero: far dots small and slow, near dots bigger and faster, wrapping at the top. Plain 2D canvas, site colours, pauses when hidden, still frame with reduced motion |
| `js/crown.js` | Three.js faceted glass crown in the voter page hero (green-tinted, light-splitting, slowly turning) |
| `js/admin.js` | Organizer page logic |
| `js/stage-fx.js` | Projector particles, spark bursts, light ring and glitter (2D canvas) |
| `assets/` | BAHAMA logo |
| `supabase/*.sql` | Database tables and functions, exactly as applied (01 → 02 → 03 → 04) |
| `claude-artifact/` | Earlier claude.ai version of the page, kept for reference |

## Backend

Data lives in Supabase, in tables prefixed `kq_` inside an existing project. They don't touch any other tables there.

| Table | Contents | Public can |
| --- | --- | --- |
| `kq_settings` | Voting status and event name | read |
| `kq_nominees` | Name, category, photo | read |
| `kq_votes` | One row per device | nothing (only via `kq_cast_vote` / `kq_my_vote`) |
| `kq_results` | Tallies, written at the reveal | read |
| `kq_admin` | Hashed admin PIN | nothing |
| `kq_comments` | Guest comments, one per phone per nominee | nothing (only via `kq_comment_counts`, `kq_comments_for`, `kq_comment`, `kq_uncomment`) |

Every write goes through a database function. Organizer functions (`kq_admin_*`) check the PIN inside the database, so the anon key in `js/config.js` is safe to publish: on its own it can only read nominees, status and revealed results, and cast a vote while voting is open.

## Hosting

GitHub Pages serves the site from the `main` branch root. After a push, wait for the **pages build and deployment** run in the Actions tab, then hard-refresh (Ctrl+F5).

The CSS and JS links in `index.html` and `admin.html` end in `?v=<timestamp>`. Bump that number whenever those files change, so phones that already opened the site load the new version instead of a cached one.

## Stress test (November 2026)

Database, simulated party of 1,500 voters and 30 nominees with photos (run inside a rolled-back transaction):
1,500 votes in 0.14 s total; 300 repeat votes from one phone counted once; admin live count ~6 ms per refresh.

Phones, 40 nominees on simulated 3G with a 4x slower CPU: ballot visible in ~4 s, all photos in ~15 s;
idle polling ~10 bytes per check; no polling while the tab is hidden; reload uses photos already on the phone;
triple-tapping Cast ballot sends one vote; casting offline keeps the picks; memory flat after 150 updates.

Fixed as a result: photos are no longer re-downloaded on every refresh, the site no longer uses the
Realtime connections that the Boom Carwash app shares, wrong-PIN lockout is per connection, and a ballot
that loses a nominee (organizer removed them) can be completed again instead of being stuck.

Comments are rate-limited in the database: one write per phone every 3 seconds and at most 2,000 comment writes per 5 minutes overall. Other phones never receive device IDs. Removing a nominee also removes their comments.
