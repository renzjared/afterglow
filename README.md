# Afterglow GitHub Pages snapshot

This directory is a self-contained static site package for GitHub Pages. It contains the current imported Discord play archive plus the server and user metadata snapshots. The deployed site does not need the bot to be online.

## Deploy from this workspace

This repository is the deployable Afterglow site. Its GitHub Pages deployment serves the repository root. In the GitHub repository settings, set **Pages → Build and deployment → Source** to **Deploy from a branch** with the `main` branch and `/(root)` folder (or keep the repository's configured deployment workflow). The public address is:

`https://renzjared.github.io/afterglow/`

The Open Graph and Twitter preview tags use that address and `og-image.png`. If the repository owner/name changes, update the canonical, `og:url`, `og:image`, and `twitter:image` values in `index.html`, plus `PAGES_URL` in the bot command.

## Data and access

The site reads only the frozen `resources/utils/imported-discord-plays.jsonl` snapshot and its two metadata caches. It does not combine the imported logs with live play history. To refresh what is published, recopy those three files from `renz-bot-5/resources/utils/` into this directory and into `dev/MusicBot-master/docs/afterglow/resources/utils/` before pushing.

There is no login. Anyone who can reach the published site can fetch the entire JSONL and metadata files, including requester/server IDs, play history, and cached names/avatar URLs. URL filters (`?user=…`, `?server=…`, and the temporary `?owner=1` selector) only change what the page displays; they are not access controls. Publish only if that snapshot is intended to be public.

## Snapshot counts (prepared 2026-12-04)

- 4,325 imported play records.
- 5 servers and 15 requester profiles have at least 3 unique tracks in this snapshot.
- The owner command `owner afterglow` uses the same local snapshot and threshold. It previews target counts and the message first; it sends only after the owner presses **Send announcement**. Broadcast messages link to this Pages address and include `og-image.png` as an image embed.
