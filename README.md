# Afterglow GitHub Pages snapshot

This directory is a self-contained static site package for GitHub Pages. It contains the imported Discord play archive, a snapshot of current player-event history, and the server and user metadata snapshots. The deployed site does not need the bot to be online.

## Deploy from this workspace

This repository is the deployable Afterglow site. Its GitHub Pages deployment serves the repository root. In the GitHub repository settings, set **Pages → Build and deployment → Source** to **Deploy from a branch** with the `main` branch and `/(root)` folder (or keep the repository's configured deployment workflow). The public address is:

`https://renzjared.github.io/afterglow/`

The Open Graph and Twitter preview tags use that address and `og-image.png`. If the repository owner/name changes, update the canonical, `og:url`, `og:image`, and `twitter:image` values in `index.html`, plus `PAGES_URL` in the bot command.

## Data and access

The site reads the frozen `resources/utils/imported-discord-plays.jsonl` Discord-message archive and the `resources/utils/play-history.jsonl` player-event snapshot, plus its metadata caches. The Discord archive is preserved as-is. Player events are preferred when the same server, requester, track, and timestamp within 10 seconds appear in both sources; this avoids counting a queue/start embed and the resulting actual playback twice while keeping both source files intact. To refresh what is published, copy `imported-discord-plays.jsonl` from `renz-bot-5/resources/utils/` and `play-history.jsonl` from the active bot's `resources/utils/`, plus the metadata caches, into this directory before pushing.

## Track genres

Run `python enrich-track-genres.py` to enrich distinct artist/title pairs using TheAudioDB track metadata. It uses the provider's public free key, stays below the free-tier limit of 30 requests per minute, saves progress after each track, and can be rerun to resume. It auto-accepts only exact normalized track-title and artist matches; possible or missing matches go to `resources/utils/track-genre-review.csv` for review. The review list keeps the original archived artist/title and any parsed title candidates separate. Add corrections keyed by the exact archived pair to `resources/utils/track-genre-overrides.json`, for example:

```json
{
  "tracks": [
    { "artist": "exact archived artist value", "title": "exact archived title", "genres": ["j-pop", "rock"] }
  ]
}
```

Then rerun the script. TheAudioDB's track records include genre and style fields, but some tracks may have neither. Use `python enrich-track-genres.py --retry-unmatched` to try unresolved tracks again after a service outage or manual cleanup.

After enrichment, `resources/utils/track-genres.json` is the static cache consumed by the site. The genre card appears only when the selected plays have matched track genres. Each tagged genre receives the track's full play count and full known listening minutes; multi-genre songs intentionally make genre totals overlap. Artist-level tags are not copied onto tracks.

There is no login. Anyone who can reach the published site can fetch the entire JSONL and metadata files, including requester/server IDs, play history, and cached names/avatar URLs. URL filters (`?user=…`, `?server=…`, and the temporary `?owner=1` selector) only change what the page displays; they are not access controls. Publish only if that snapshot is intended to be public.

## Snapshot counts (prepared 2026-12-04)

- 4,325 imported play records.
- 5 servers and 15 requester profiles have at least 3 unique tracks in this snapshot.
- The owner command `owner afterglow` uses the same local snapshot and threshold. It previews target counts and the message first; it sends only after the owner presses **Send announcement**. Broadcast messages link to this Pages address and include `og-image.png` as an image embed.
