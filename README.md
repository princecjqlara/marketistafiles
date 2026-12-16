# Marketista Files

A self-hosted classroom for the twelve portrait videos in the Facebook Ads Masterclass. The Taglish titles, summaries and short headlines, plus English takeaways and exercises, are in `lessons.json`. The lesson illustrations and custom lettering live in `public/covers.js`. The course banner and folder logo are in `public/course.svg` and `public/brand.svg`. Figures refer to Mia’s fictional shop.

## Run locally

Use Node 25.1 or a compatible Node 24+ installation. No package installation or external API key is required. From this folder, run `npm start` and open http://127.0.0.1:3000. Keep the server running while using the site.

The repository contains the application code and public artwork. Supply the private media and worksheets separately before starting the server. Keep these files together when moving the app.

- `public/`, `package.json`, `server.mjs`, `media.mjs`, `auth.mjs`, `contacts.mjs`, `lessons.json`
- `Masterclass-v11/Motion-Cut/` with all twelve numbered MP4s from 00 through 11
- `Masterclass-v11/Course/Ad-Tracker.xlsx` and `Masterclass-v11/Course/Presenter-calculator.xlsx`

The app reads local copies of the videos in the shared Drive folder. Replacing the originals on Drive does not update the site. Restart the server after changing the catalogue. When a source changes or the cache is missing, the server uses FFmpeg to package the lessons into short segments without re-encoding. Set `FFMPEG` to the executable path or put it on PATH. Run `npm run prepare-media` to prepare the cache in advance. Allow about 6.8 GB for `.stream-cache/`. Keep it private alongside the original videos.

## Environment

The npm scripts load an optional local `.env`. Copy `.env.example` to `.env` on a new machine and fill in only the settings you need. Keep real keys and connection strings out of Git and outside `public/`.

The Supabase variables are staged for future integration. `DATABASE_URL` uses the session pooler, `DIRECT_URL` the direct PostgreSQL endpoint and `TRANSACTION_POOLER_URL` the transaction pooler. Accounts, lesson progress, notes and contacts still use SQLite. Loading these settings does not transfer data or change the storage backend.

## Learning

- Home shows the course in grid or list view. Tap Resume to reopen the last watched lesson at the saved time. Finishing a lesson advances the recommendation to the next unfinished lesson. Positions save every five seconds during playback, on pause, on navigation and when leaving the page. A lost connection can delay saves. Accounts created before the upgrade initially use the newest unfinished record available.
- Swipe up or down on the video, use the arrow keys or select a lesson from Lessons. Press Space when the page has focus to toggle playback. On phones, tap Recap below the player to jump to the written material.
- The catalogue and written overviews are public. Any student can create a free account to play all videos and download the two workbooks.
- Bookmarks, playback position, completion and saved notes belong to the account. Use **Save note** before leaving. The end of each video opens a diagram and a short exercise. Completing a lesson also works manually.
- Open the account menu to change your password. At midnight in Manila on the 1st and 15th, existing users must choose a new password before continuing with protected content. The old one is needed to make the change. No shared password is generated.

## Contacts and data

The SQLite database defaults to `data/classroom.sqlite`. Run `npm run contacts` on the server to create a new timestamped CSV next to it. This exports names, emails and optional phone numbers. Keep the database, exports and backups private. The web server has no export route. User contact details and notes are stored as plain text in the database. Passwords are salted and hashed with scrypt.

## Before public access

Run a single server with persistent private storage. Set `HOST` and `PORT` for the host, `DATA_DIR` for the data directory and `PUBLIC_ORIGIN` to the exact HTTPS site origin. Use HTTPS outside localhost so browser decryption works. Disable shared caching for `/watch/`, `/api/` and `/resources/`. Configure per-client rate limits at the proxy. Built-in login throttling tracks the direct peer and is local to one process. Only expose the Node service through the proxy. A static file host cannot run the account and video routes.

All 12 videos require login. Playback uses encrypted HLS segments, 20-minute session-bound grants, request throttling and a masked account overlay. The original MP4s have no direct web route. Browser playback still delivers content to an authorized device. These measures deter casual copying and link reuse. They cannot prevent a determined viewer from saving or recording playback. Licensed DRM would require a separate packaging and license service.

Review permissions on the original shared Drive folder separately. Account checks on the website do not restrict Drive links. Review the instructor’s notes on examples and service terms before launch. Use your own privacy notice and data retention policy. There is no email verification, forgotten-password delivery or paid enrollment system.

Run `npm test` for the account, calendar, protected media and contact export tests. `npm run check` checks JavaScript syntax. The Node version used for verification prints an experimental SQLite warning.

DM Sans and Anton are served locally with their licenses in `public/`.
