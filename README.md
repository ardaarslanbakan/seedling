# Seedling

<p align="center">
  <img src="docs/images/logo-wide.svg" width="240" alt="Seedling">
</p>

A Memrise-style vocabulary app that runs in your browser. Import word lists from CSV files or Anki decks (or type them in), learn them with quick multiple-choice, tapping and typing tests, then review them on a spaced-repetition schedule.

<p align="center">
  <img src="docs/images/games.png" width="640" alt="A course page showing progress, the Learn, Review, Speed review and Difficult words buttons, and the Games tab">
</p>

<p align="center">
  <img src="docs/images/question.png" height="270" alt="A multiple-choice question asking for the meaning of the Finnish word omena">
  <img src="docs/images/phone-dark.png" height="270" alt="A typing question on a phone in dark mode, with buttons for special letters">
</p>

## Features

- **Learn and review** with multiple-choice, typing, tapping and listening tests on a spaced-repetition schedule
- **Seven games** and a garden that grows with your vocabulary
- **Import** CSV files, Anki decks and Memrise course downloads, including audio and progress
- **Works offline** and installs on phones and computers
- **Syncs** courses, progress and audio between your devices, through a server you host yourself
- Points, a daily goal, a day streak, light and dark mode

## Games

<p align="center">
  <img src="docs/images/leaves.png" height="380" alt="Falling leaves: words drift down on leaves while the player types their meanings">
  <img src="docs/images/crossword.png" height="380" alt="A small crossword of Finnish words with English clues">
  <img src="docs/images/pairs.png" height="380" alt="Pair up: a board of words and meanings to match">
</p>

| Game | What you do |
|---|---|
| **Pair up** | Match words and meanings against the clock |
| **True or false** | Decide whether a meaning fits a word, by tapping or swiping |
| **Falling leaves** | Type each word's meaning before its leaf lands |
| **Long or short?** | Listen and pick the spelling with the right long and short sounds (Finnish only) |
| **Listen and spell** | Put the letters of a spoken word in order |
| **Word builder** | Join two words into a compound, such as *jää* + *kaappi* = *jääkaappi* |
| **Crossword** | Solve a small crossword made from words you know |

Games favour difficult and due words. They earn points and keep your streak going, but never change when a word is due. A word you miss twice joins your difficult words.

**Your garden** grows a plant for every word you've learned. Plants get bigger as you review on time and droop when a review is due.

<p align="center">
  <img src="docs/images/garden.png" width="640" alt="The garden, with a bed of flowers for each level and a few drooping plants that need a review">
</p>

## Run it

Requires Node 16 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

## How it works

- **Learn**: 5 new words per session (configurable). Each word is shown once, then tested until you've got it right 5 times: pick the meaning, pick the word, build or type it. Then it's "planted".
- **Review**: planted words come back after 4 h, 12 h, 1 d, 3 d, 6 d, 12 d, 24 d, 48 d, 96 d and 180 d. A mistake sends the word back to 4 h and asks it again later in the session.
- **Speed review**: multiple choice against a 9-second clock, 3 lives. Doesn't change the schedule.
- **Difficult words**: words you've got wrong twice recently. Getting them right takes them off the list.
- **Typing** ignores case and punctuation, accepts any answer separated by `,` `;` `/` or `|`, ignores `(notes in brackets)`, forgives one typo (two in long words) and missing accents (unless you turn on strict accents).
- **Audio**: imported Anki audio is used where there is any. Otherwise set a speech language in the course settings to use your device's voices.

## Importing

- **CSV / TSV / pasted lists**: any column order; you pick which column is the word and which is the meaning. A `Level` column splits words into levels; otherwise they're split into levels of 20. See `samples/spanish-starter.csv`.
- **Anki decks (`.apkg`)**: both the old and the new (Anki 2.1.50+) export formats, including audio and images. Subdecks become levels; if there's only one deck, level tags (`Course::004_Level_name`) are used instead.
- **Memrise course downloads**: drop the whole download folder (the CSV, `info.md` and the media folder). Levels, audio, part of speech, pronunciation, hidden alternative spellings and your Memrise progress (learned words, next review dates, difficult and ignored marks) all come across.
- **Merging**: importing into an existing course (Settings → Import more words) matches words already there instead of duplicating them, and fills in progress, alternative spellings, audio and extra info. A good recipe: import the `.apkg`, then import the Memrise folder into that course to bring your progress.
- **Repeated words**: courses that repeat the same word and meaning in several levels can be imported with each word only once (on by default).
- Anki's "Cards in Plain Text" `.txt` export isn't supported: it holds rendered card HTML, not your words. Use the `.apkg` instead.

## Host it yourself, with sync

A Cloudflare Worker serves the app plus a small sync API, with a D1 database (see `worker/`). You need a Cloudflare account and Node 20 or newer.

```bash
npx wrangler login
npx wrangler d1 create seedling
cp wrangler.jsonc wrangler.local.jsonc
```

Put the database ID that prints into `wrangler.local.jsonc`. That file is ignored by Git, so your own IDs stay on your machine. Then create the tables, deploy, and choose a long random sync key:

```bash
npx wrangler d1 execute seedling --remote --file worker/schema.sql --config wrangler.local.jsonc
npm run deploy
npx wrangler secret put SYNC_KEY --config wrangler.local.jsonc
```

- **Install it**: open your app's address and add it to the Dock (Safari: File → Add to Dock) or the phone's home screen (Share → Add to Home Screen). It works offline once opened.
- **Sync**: every device connects with the same private sync key. On a connected device, Home → Sync between devices → Connect another device shows a QR code that pairs a new one. Newer edits win.
- **Lost every device?** Set a new key with the last command above and connect again; your data stays on the server.

## Your data

Everything is stored in your browser (IndexedDB). Use **Back up progress** on the home screen now and then. The backup has courses and progress but not imported audio and images.

## License

[MIT](LICENSE)
