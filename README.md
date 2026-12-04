# Afterglow GitHub Pages snapshot

This directory is a self-contained static site package for GitHub Pages. It contains the current imported Discord play archive plus the server and user metadata snapshots. The deployed site does not need the bot to be online.

## Deploy from this workspace

The deployable mirror is `dev/MusicBot-master/docs/afterglow/`. The workflow at `dev/MusicBot-master/.github/workflows/deploy-afterglow-pages.yml` publishes that folder as the root of the repository's Pages site when it is pushed to `main` (or run manually from Actions). In the GitHub repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**. Once the workflow succeeds, the expected address is:

`https://renzjared.github.io/renz-bot/`

The Open Graph and Twitter preview tags use that address and `og-image.png`. If the repository owner/name changes, update the canonical, `og:url`, `og:image`, and `twitter:image` values in `index.html`, plus `PAGES_URL` in the bot command.

## Data and access

The site reads only the frozen `resources/utils/imported-discord-plays.jsonl` snapshot and its two metadata caches. It does not combine the imported logs with live play history. To refresh what is published, recopy those three files from `renz-bot-5/resources/utils/` into this directory and into `dev/MusicBot-master/docs/afterglow/resources/utils/` before pushing.

There is no login. Anyone who can reach the published site can fetch the entire JSONL and metadata files, including requester/server IDs, play history, and cached names/avatar URLs. URL filters (`?user=…`, `?server=…`, and the temporary `?owner=1` selector) only change what the page displays; they are not access controls. Publish only if that snapshot is intended to be public.

## Snapshot counts (prepared 2026-12-04)

- 4,325 imported play records.
- 5 servers and 15 requester profiles have at least 3 unique tracks in this snapshot.
- The owner command `owner afterglow` uses the same local snapshot and threshold. It previews target counts and the message first; it sends only after the owner presses **Send announcement**.
