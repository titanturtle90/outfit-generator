# Workweek

Generates your Monday–Thursday work outfits from photos of your own clothes,
balancing two things you can't easily do by eye: **colors that actually work
together**, and **wearing your whole closet** instead of the same four favourites.

Everything runs in the browser, including cutting the clothes out of their
backgrounds. Photos never leave your device unless you turn on sync, and then
they go only to your own Firebase project.

![on a phone](docs/phone.jpg)

![on a desktop](docs/desktop.jpg)

## Running it

It's a static site with no build step.

```bash
# any static server works
python3 -m http.server 8080
# then open http://localhost:8080
```

Opening `index.html` directly from the filesystem won't work — browsers refuse
IndexedDB access on `file://` origins.

To put it online, push this repo and turn on **GitHub Pages** (Settings → Pages
→ deploy from branch, root folder). There's nothing to build.

## Using it

1. **Closet**: tap **Add clothes** and pick one or many photos; they queue up
   one after another. Each piece is cut out of its background, and its color is
   read from what is left. The name writes itself from the brand,
   style and color, so "Uniqlo Polo Navy". Tap any name, in the closet or full
   screen, to type your own; clear it to get the automatic one back.

   The color is a text box. Type over it when it is wrong: names ("navy"), the
   words people use for them ("maroon", "off-white"), a modifier ("dark olive")
   or a raw hex. A word the app cannot place is refused rather than guessed at.

   Tap a piece to see it full screen. From there you can switch between the
   cutout and the original photo, edit it, or **bench** it, which keeps it in the
   closet but out of outfits.
2. **Week**: one outfit at a time on a phone, the whole week on a desktop.
   - **Swipe a shirt, pants or shoes sideways** to swap just that piece. The
     best matches for the rest of the outfit are nearest, in both directions;
     pieces another day is using come last and say so. Swapping pins the day.
   - **Shuffle** re-rolls the day. **Pin** protects it from the week shuffle.
   - **Wear this** logs it. This is the one habit the app needs from you: it is
     what the variety tracking runs on.
3. **History**: what you wore, and what is still waiting for a turn.
4. **Settings**: sync, work days, rotation gaps, and backup.

### Wrinkles

On plain cloth a wrinkle is only light and shadow, so `js/smooth.js` works out how
light the cloth would be lying flat and moves each area most of the way there.
Weave, seams, collars, buttons and logos stay. Pieces that look patterned are
skipped, because there light and dark are the garment; faint checks can slip
through and fade, so any piece can be switched back. Only the choice is stored
and synced: every device draws the result from the untouched photo.

### Wrong category

Pants saved as a shirt would be planned as one. Each piece's outline is checked
once on the device, and anything that looks misfiled is left out of outfits and
put to you: **Pants** or **Shirt**. The add form uses the same check to pick the
category for you. It does not recognise shoes or shorts.

### Cutouts

A small neural network (U-2-Net, 4.6 MB) runs on the device through ONNX Runtime
and marks which pixels are the garment. Only that stencil is stored, next to the
untouched photo, so any cutout can be switched off. It works best with the
garment on a hanger against a plain wall. The hanger usually stays, and a gap
between trouser legs or inside a collar can keep a bit of wall. The model
downloads (about 8 MB compressed) the first time you add a photo.

## How outfits get picked

Every possible shirt + pants + shoes combination is scored on two axes, blended
at a fixed weight of 0.5 — see `COLOR_WEIGHT` in `js/outfit.js` for the
simulation results behind that number. Briefly: color quality is flat anywhere
between 0.5 and 0.7, so there is nothing to gain by favouring it harder, while
past 0.8 rotation falls apart and pieces stop being worn at all. 0.5 keeps every
wear count within one of every other and scores as well on color as anything
above it.

### Color

Scoring follows the rules people actually dress by, in `js/color.js`:

- **Neutrals do the heavy lifting.** Navy, olive, khaki, denim, cream, grey,
  black and brown are treated as neutrals even though several are saturated
  hues, because that's how they behave in a wardrobe. A neutral next to a color
  is the highest-scoring pairing there is.
- **Hue relationships.** Neighbours on the color wheel (analogous) and opposites
  (complementary) both read as deliberate. The arc in between is the awkward
  zone and gets marked down hard.
- **Two loud colors fight.** Both pieces heavily saturated is a penalty.
- **Contrast matters regardless of hue.** Two pieces of similar brightness blur
  into one shape, so low light/dark separation is penalised even when the hues
  are fine — that's why charcoal-on-charcoal scores below white-on-navy.
- **Shoes answer to the trousers.** Weighted toward the pants, with the two
  classic rules enforced: black shoes fight brown or tan trousers, brown shoes
  fight black ones. Shoes matching the trouser tone is fine, unlike clothes.

### Variety

Per item, in `js/outfit.js`:

- **Under-use** — how far below the rest of its category this item's wear count
  sits.
- **Recency** — how long since it was last worn, measured against a target gap
  that scales with your closet. With 20 shirts and four wearing days, a shirt
  should come round about every five weeks, and that's the gap it rewards. A
  small closet gets a proportionally smaller target, so the rule never becomes
  impossible to satisfy.
- Anything worn recently is heavily discounted, never-worn items go to the front
  of the queue, and a shirt + pants pairing you've had recently is penalised
  even when both pieces are individually due.

Within a week no item repeats — unless your closet is too small, in which case
repeats get *priced* rather than blocked, so two shirts across four days
alternate evenly instead of the better-scoring one running three times.

## Your data

Out of the box the closet, the photos and the history live in this browser's
IndexedDB — nothing is uploaded and each browser keeps a separate closet.
Photos are downscaled to 1400px on the way in. Turn on sync below and the same
closet follows you across devices instead.

**Settings → Save a backup** writes a single JSON file with the images embedded. On a
phone it opens the share sheet (AirDrop, Messages, a cloud drive); elsewhere it
downloads. **Restore a backup** replaces what's there, photos and wear history included.
Useful as a backup whether or not sync is on.

## Syncing across devices

Optional, off by default, and it needs a Firebase project of your own. Photos
are stored in Firestore rather than Cloud Storage specifically so that the free
Spark plan is enough — **no billing account or credit card required.** A 1400px
JPEG is 150-560KB against a 1 GiB allowance, so a hundred pieces use well under
100 MB.

**In the [Firebase console](https://console.firebase.google.com):**

1. **Add project.** Name it anything; Google Analytics can be off.
2. **Build → Firestore Database → Create database.** Choose *production mode*
   and a region near you.
3. **Build → Authentication → Get started → Google → Enable**, set a support
   email, Save.
4. **Firestore Database → Rules**, replace what's there with the contents of
   [`firestore.rules`](firestore.rules), and Publish. This is the part that
   actually protects your data — don't skip it.
5. **Authentication → Settings → Authorized domains → Add domain**, and add the
   domain you serve the app from (e.g. `titanturtle90.github.io`).
6. **Project settings (gear) → Your apps → Web (`</>`)**, register the app, and
   copy the `firebaseConfig` values.

**In this repo:** copy `apiKey`, `authDomain`, `projectId` and `appId` from that
snippet into [`js/firebase-config.js`](js/firebase-config.js), then commit and
push. Use the values from *your* console — the placeholders in that file are
shaped like the real thing but belong to no project, and sign-in fails with
Google's unhelpful "the requested action is invalid" if they are left in. The
app checks for them and says so in Settings.

**On each device:** open the app → **Settings → Sign in with Google**.

The first device you sign in on uploads the closet it already has. Sign in on
the others and the same closet appears, updating live as you add clothes or
mark outfits worn. Signing out returns that browser to its own local copy.

Those config values are safe to commit: Firebase web config is public in every
app that uses it, and it grants nothing on its own. The security rules are what
matter, and they allow a signed-in person to read and write their own closet
and nothing else — verified against the emulator for unauthenticated reads,
cross-user reads and writes, and access outside `/users`.

Leave `js/firebase-config.js` blank and none of this exists: no sign-in UI, no
network calls, and the Firebase SDK is never even downloaded.

## Releasing a change

Every script and stylesheet address ends in `?v=5`. Raise that number everywhere
(`index.html` and the imports in `js/ui/`) with each release, or phones can mix
cached old files with new ones for a few minutes.

## Tests

The two engine modules are pure and covered by a dependency-free suite:

```bash
node tests/engine.test.js
```

84 assertions over color naming and classification, the harmony and shoe rules,
date handling, week generation, degenerate closets (empty, no shoes, fewer
clothes than days), locking, single-day re-rolls,
swap ranking, and a twelve-week rotation
simulation that asserts wear counts stay within one of each other while the
average color score holds above 85.

## Layout

```
index.html            the page shell
css/app.css           styling
js/ui/main.js         startup and navigation
js/ui/state.js        what the app knows and every rule for changing it
js/ui/week.js         the stacked outfit and its swipeable rows
js/ui/                closet, viewer, editor, history, settings, sync session
js/ui/rename.js       the tap-to-edit name
js/ui/check.js        spots pieces filed in the wrong category
js/cutout.js          background removal; cutout-worker.js runs the model
js/smooth.js          wrinkle smoothing; also runs as its own worker
js/color.js           color math, garment naming, extraction, harmony rules
js/outfit.js          scoring, week generation, swap ranking (no DOM, no storage)
js/db.js              local IndexedDB store
js/cloud.js           Firestore store, same interface as db.js
js/store.js           picks between the two; the app only ever calls this
js/firebase-config.js your Firebase project, or blank for local-only
vendor/cutout/        the model and its runtime, with licenses noted
firestore.rules       security rules to paste into the Firebase console
tests/engine.test.js
```

`color.js` and `outfit.js` touch neither the DOM nor storage, which is what
makes them testable in plain Node. `db.js` and `cloud.js` expose the same
fourteen methods, so `store.js` can swap one for the other at sign-in without
any call site knowing.
