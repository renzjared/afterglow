#!/usr/bin/env python3
"""Enrich imported track names with track-level TheAudioDB genres.

Run from any directory: python enrich-track-genres.py [--limit N]
TheAudioDB requests are serialized to stay within its free-tier rate limit.
Results are checkpointed after each track so the process can be resumed safely.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parent
UTILS = ROOT / "resources" / "utils"
PLAYS_FILE = UTILS / "imported-discord-plays.jsonl"
CACHE_FILE = UTILS / "track-genres.json"
OVERRIDES_FILE = UTILS / "track-genre-overrides.json"
REVIEW_FILE = UTILS / "track-genre-review.csv"
PROVIDER = "TheAudioDB"
API_ROOT = "https://www.theaudiodb.com/api/v1/json/123"
MIN_REQUEST_INTERVAL = 2.1  # The free API tier allows 30 requests per minute.


def norm(value: str) -> str:
    value = unicodedata.normalize("NFKC", str(value or "")).lower()
    return " ".join(value.split())


def key_for(artist: str, title: str) -> str:
    return f"{norm(artist)}\0{norm(title)}"


def unique_tracks() -> dict[str, dict]:
    tracks: dict[str, dict] = {}
    if not PLAYS_FILE.exists():
        raise FileNotFoundError(f"Play archive not found: {PLAYS_FILE}")
    with PLAYS_FILE.open(encoding="utf-8") as archive:
        for line_number, line in enumerate(archive, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                print(f"Skipping malformed JSONL row {line_number}: {exc}", file=sys.stderr)
                continue
            artist = str(row.get("artist") or row.get("author") or "").strip()
            title = str(row.get("title") or row.get("trackTitle") or "").strip()
            if not artist or not title:
                continue
            key = key_for(artist, title)
            track = tracks.setdefault(key, {"artist": artist, "title": title, "videoIds": set()})
            uri = str(row.get("uri") or row.get("url") or "")
            match = re.search(r"(?:[?&]v=|youtu\.be/)([A-Za-z0-9_-]{11})", uri)
            if match:
                track["videoIds"].add(match.group(1))
    for track in tracks.values():
        track["videoIds"] = sorted(track["videoIds"])
    return tracks


def load_json(path: Path, default):
    if not path.exists():
        return default
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def save_cache(entries: dict[str, dict]) -> None:
    ordered = sorted(entries.values(), key=lambda item: (norm(item.get("artist")), norm(item.get("title"))))
    payload = {
        "schemaVersion": 1,
        "provider": "TheAudioDB track genres",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "trackMatchPolicy": "Exact normalized recording title and artist credit; uncertain matches require review.",
        "tracks": ordered,
    }
    UTILS.mkdir(parents=True, exist_ok=True)
    temporary = CACHE_FILE.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(CACHE_FILE)


def lucene_phrase(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def track_identity_candidates(artist: str, title: str) -> list[tuple[str, str, str]]:
    """Return conservative artist/title candidates from common video-title formats."""
    candidates: list[tuple[str, str, str]] = []

    def add(candidate_artist: str, candidate_title: str, method: str) -> None:
        candidate_artist = candidate_artist.strip(" \t-–—|:[]()【】『』「」")
        candidate_title = candidate_title.strip(" \t-–—|:[]()【】『』「」")
        pair = (norm(candidate_artist), norm(candidate_title))
        if candidate_artist and candidate_title and pair not in {(norm(a), norm(t)) for a,t,_ in candidates}:
            candidates.append((candidate_artist, candidate_title, method))

    add(artist, title, "archive artist/title")
    title_variants = [title.strip()]
    upload_suffix = re.compile(
        r"\s*[\[(（【](?:official(?:\s+(?:music\s+)?(?:video|audio|mv))?|lyrics?|lyric\s+video|music\s+video|audio|visuali[sz]er|rom(?:aji)?\s*[/|&]\s*eng|eng\s*[/|&]\s*rom(?:aji)?|full\s+album|lyrics?\s+translation|translation|전곡해석|가사|字幕|和訳)[^\])）】]*[\])）】]\s*$",
        re.IGNORECASE,
    )
    stripped = title.strip()
    while True:
        cleaner = upload_suffix.sub("", stripped).strip()
        if cleaner == stripped or not cleaner:
            break
        stripped = cleaner
        title_variants.append(stripped)

    for variant in title_variants:
        # Common music-video title form: "Artist - Song". Every candidate
        # still needs an exact track-title and artist match in TheAudioDB.
        pieces = re.split(r"\s+(?:-|–|—|\|)\s+", variant, maxsplit=1)
        if len(pieces) == 2:
            add(pieces[0], pieces[1], "artist - title in video title")
            if norm(pieces[0]) == norm(artist):
                add(artist, pieces[1], "archive artist prefix in video title")

        # Localized title form: 【Artist】Song or [Artist] Song.
        bracketed = re.match(r"^\s*[【\[(（『「]([^】\])）』」]+)[】\])）』」]\s*(.+?)\s*$", variant)
        if bracketed:
            add(bracketed.group(1), bracketed.group(2), "bracketed artist in video title")

        # The parenthetical title is often an English transliteration of a
        # non-Latin title (e.g. Japanese title followed by its romanization).
        alternate = re.match(r"^(.+?)\s*[（(]([^()（）]+)[）)]\s*$", variant)
        if alternate:
            add(artist, alternate.group(1), "parenthetical title variant")
            add(artist, alternate.group(2), "parenthetical alternate title")

    return candidates


class TheAudioDBClient:
    def __init__(self):
        self.last_request = 0.0

    def get_json(self, endpoint: str, params: dict[str, str]) -> dict:
        url = f"{API_ROOT}/{endpoint}?{urllib.parse.urlencode(params)}"
        for attempt in range(4):
            delay = MIN_REQUEST_INTERVAL - (time.monotonic() - self.last_request)
            if delay > 0:
                time.sleep(delay)
            request = urllib.request.Request(url, headers={
                "User-Agent": "AfterglowGenreEnricher/1.0 (https://github.com/renzjared/afterglow)",
                "Accept": "application/json",
            })
            self.last_request = time.monotonic()
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    return json.load(response)
            except urllib.error.HTTPError as exc:
                if exc.code not in (429, 500, 502, 503, 504) or attempt == 3:
                    raise
                wait = 65 if exc.code == 429 else min(10 * (attempt + 1), 60)
                print(f"TheAudioDB returned HTTP {exc.code}; retrying in {wait:g}s", file=sys.stderr)
                time.sleep(wait)
            except urllib.error.URLError:
                if attempt == 3:
                    raise
                time.sleep(min(10 * (attempt + 1), 60))
        raise RuntimeError("TheAudioDB request retries exhausted")

    def find_exact_track(self, artist: str, title: str) -> tuple[dict | None, list[dict], int]:
        response = self.get_json("searchtrack.php", {"s": artist, "t": title})
        expected_artist, expected_title = norm(artist), norm(title)
        exact = []
        candidates = []
        results = response.get("track") or []
        if isinstance(results, dict):
            results = [results]
        for item in results:
            candidate_title = str(item.get("strTrack") or "")
            candidate_artist = str(item.get("strArtist") or "")
            candidate = {
                "recordingId": item.get("strMusicBrainzID") or "",
                "providerTrackId": item.get("idTrack") or "",
                "candidateTitle": candidate_title,
                "candidateArtist": candidate_artist,
            }
            if len(candidates) < 5:
                candidates.append(candidate)
            if norm(candidate_title) == expected_title and norm(candidate_artist) == expected_artist:
                genres = sorted({
                    str(item.get(field) or "").strip()
                    for field in ("strGenre", "strStyle")
                    if str(item.get(field) or "").strip()
                    and str(item.get(field) or "").strip().casefold() not in {"...", "n/a", "unknown", "none"}
                }, key=norm)
                exact.append({**candidate, "genres": genres})
        return (exact[0] if len(exact) == 1 else None), candidates, len(exact)


def load_overrides() -> dict[str, dict]:
    raw = load_json(OVERRIDES_FILE, {"tracks": []})
    overrides = {}
    for item in raw.get("tracks", []):
        artist, title = str(item.get("artist") or "").strip(), str(item.get("title") or "").strip()
        if artist and title:
            overrides[key_for(artist, title)] = item
    return overrides


def write_review(entries: dict[str, dict], overrides: dict[str, dict]) -> None:
    rows = []
    for key, entry in entries.items():
        if entry.get("status") not in ("review", "unmatched", "lookup_failed"):
            continue
        if key in overrides:
            continue
        for candidate in entry.get("candidates", []) or [{}]:
            rows.append({
                "artist": entry.get("artist", ""),
                "title": entry.get("title", ""),
                "status": entry.get("status", ""),
                "candidate_artist": candidate.get("candidateArtist", ""),
                "candidate_title": candidate.get("candidateTitle", ""),
                "candidate_score": candidate.get("score", ""),
                "candidate_method": candidate.get("matchMethod", ""),
                "recording_id": candidate.get("recordingId", ""),
                "provider_track_id": candidate.get("providerTrackId", ""),
            })
    with REVIEW_FILE.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["artist", "title", "status", "candidate_artist", "candidate_title", "candidate_score", "candidate_method", "recording_id", "provider_track_id"])
        writer.writeheader()
        writer.writerows(rows)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=0, help="process at most N uncached tracks (useful for a small pilot)")
    parser.add_argument("--retry-unmatched", action="store_true", help="retry previously unmatched/review tracks")
    parser.add_argument("--refresh", action="store_true", help="redo all automatic lookups (manual overrides still win)")
    args = parser.parse_args()

    tracks = unique_tracks()
    cache = load_json(CACHE_FILE, {"tracks": []})
    entries = {key_for(item.get("artist", ""), item.get("title", "")): item for item in cache.get("tracks", [])}
    overrides = load_overrides()
    pending = []
    for key, track in tracks.items():
        if key in overrides:
            item = overrides[key]
            entries[key] = {
                "artist": track["artist"], "title": track["title"],
                "genres": sorted({str(g).strip() for g in item.get("genres", []) if str(g).strip()}, key=norm),
                "source": "manual override", "matchLevel": "track", "confidence": "reviewed",
                "recordingId": item.get("recordingId", ""), "status": "matched",
                "videoIds": track["videoIds"],
            }
            continue
        previous = entries.get(key)
        retry_previous = args.retry_unmatched and previous and previous.get("status") in ("review", "unmatched", "lookup_failed")
        if previous and previous.get("source") == PROVIDER and not args.refresh and not retry_previous:
            previous["videoIds"] = track["videoIds"]
            continue
        pending.append((key, track))
    if args.limit > 0:
        pending = pending[:args.limit]

    print(f"{len(tracks)} unique artist/title tracks; {len(pending)} need enrichment; {len(overrides)} manual overrides.")
    client = TheAudioDBClient()
    try:
        for index, (key, track) in enumerate(pending, 1):
            entry = {
                "artist": track["artist"], "title": track["title"], "genres": [],
                "source": PROVIDER, "matchLevel": "track", "confidence": "unmatched",
                "recordingId": "", "status": "unmatched", "videoIds": track["videoIds"],
                "candidates": [],
            }
            exact_matches = []
            all_candidates = []
            ambiguous_exact = False
            identity_candidates = track_identity_candidates(track["artist"], track["title"])
            for match_artist, match_title, method in identity_candidates:
                exact, candidates, exact_count = client.find_exact_track(match_artist, match_title)
                for candidate in candidates:
                    candidate["matchMethod"] = method
                    all_candidates.append(candidate)
                if exact_count > 1:
                    ambiguous_exact = True
                    break
                if exact:
                    exact["matchedArtist"] = match_artist
                    exact["matchedTitle"] = match_title
                    exact["matchMethod"] = method
                    exact_matches.append(exact)
                    break
            entry["candidates"] = all_candidates[:10]
            exact = exact_matches[0] if exact_matches and not ambiguous_exact else None
            if exact:
                entry["recordingId"] = exact["recordingId"]
                entry["matchedArtist"] = exact["matchedArtist"]
                entry["matchedTitle"] = exact["matchedTitle"]
                entry["matchMethod"] = exact["matchMethod"]
                entry["providerTrackId"] = exact.get("providerTrackId", "")
                entry["confidence"] = "exact artist and title"
                entry["genres"] = exact.get("genres", [])
                entry["status"] = "matched" if entry["genres"] else "matched_no_genres"
            elif ambiguous_exact or all_candidates:
                entry["status"] = "review"
            entries[key] = entry
            save_cache(entries)
            write_review(entries, overrides)
            matched = sum(item.get("status") == "matched" for item in entries.values())
            print(f"[{index}/{len(pending)}] {entry['status']} ({matched} tracks with genre tags total)", flush=True)
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
        save_cache(entries)
        write_review(entries, overrides)
        print(f"Stopped safely after a TheAudioDB request error: {exc}", file=sys.stderr)
        print("Progress is saved; run the script again later to resume.", file=sys.stderr)
        return 2

    save_cache(entries)
    write_review(entries, overrides)
    matched = sum(item.get("status") == "matched" for item in entries.values())
    tagged = sum(bool(item.get("genres")) for item in entries.values())
    review = sum(item.get("status") in ("review", "unmatched", "lookup_failed") for item in entries.values())
    print(f"Finished: {matched} matched, {tagged} with genres, {review} need review/no match.")
    print(f"Cache: {CACHE_FILE}\nReview list: {REVIEW_FILE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
