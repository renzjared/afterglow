(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const el = (id) => document.getElementById(id);
  const state = {
    events: [], source: "legacy",
    server: params.get("server") || "", user: params.get("member") ? "" : (params.get("user") || ""),
    listenerUser: params.get("member") || params.get("user") || "",
    sharedView: params.get("shared") === "1", ownerMode: params.get("owner") === "1" && params.get("shared") !== "1", profileChoices: [], profileSelected: "",
    serverName: params.get("serverName") || params.get("server_name") || "",
    serverIcon: params.get("serverIcon") || params.get("server_icon") || "",
    userName: params.get("userName") || params.get("username") || "",
    userAvatar: params.get("userAvatar") || params.get("avatar") || "",
    requestedPeriod: params.get("period") || "", period: "all", loaded: false,
    invalidRows: 0, knownDurationCount: 0, lastStats: null, stories: [], currentStory: 0, viewerOpen: false, viewerHistoryPushed: false,
    soundtrackEnabled: false, soundtrackMuted: false, lastSoundtrackUri: "", soundtrackStartTimer: null, youtubePlayer: null,
    youtubePlayerReady: false, youtubePlayerLoading: false, youtubeRequest: null, serverMetadata: {}, userMetadata: {},
    trackGenreMetadata: new Map(), soundcloudWidget: null
  };
  try { state.serverMetadata = JSON.parse(localStorage.getItem("afterglow-server-metadata-v1") || "{}"); } catch { state.serverMetadata = {}; }
  try { state.userMetadata = JSON.parse(localStorage.getItem("afterglow-user-metadata-v1") || "{}"); } catch { state.userMetadata = {}; }
  const serverMetadataReady = (async () => {
    try {
      const [serversResponse, usersResponse, genresResponse] = await Promise.all([
        fetch(new URL("resources/utils/server-metadata.json", window.location.href), { cache: "no-store" }),
        fetch(new URL("resources/utils/user-metadata.json", window.location.href), { cache: "no-store" }),
        fetch(new URL("resources/utils/track-genres.json", window.location.href), { cache: "no-store" })
      ]);
      if (serversResponse.ok) state.serverMetadata = { ...state.serverMetadata, ...(await serversResponse.json()) };
      if (usersResponse.ok) state.userMetadata = { ...state.userMetadata, ...(await usersResponse.json()) };
      if (genresResponse.ok) {
        const genreData = await genresResponse.json();
        state.trackGenreMetadata = new Map((genreData.tracks || [])
          .filter(track => track?.artist && track?.title)
          .map(track => [trackGenreKey(track.artist, track.title), track]));
      }
    } catch { /* The optional cache file may not exist. */ }
  })();
  const monthFormatter = new Intl.DateTimeFormat(undefined, { month: "short" });
  const dateFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }
  function typewriterMarkup(value) {
    const text = String(value ?? "");
    let index = 0;
    const letters = [...text].map(char => char === "\n" ? "<br>"
      : `<span class="repeat-tease-letter" style="--letter-index:${index++}">${char === " " ? "&nbsp;" : escapeHtml(char)}</span>`).join("");
    const ellipsisDelay = (0.28 + index * 0.052).toFixed(2);
    return `<span class="repeat-tease-copy" aria-label="${escapeHtml(text.replace(/\n/g," "))}"><span aria-hidden="true">${letters}</span><span class="repeat-ellipsis" style="--ellipsis-start:${ellipsisDelay}s" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span>`;
  }
  function clean(value) { return String(value ?? "").trim(); }
  function normalizeArtistName(value) {
    return clean(value).replace(/\s+/g, " ").replace(/\s+-\s+topic\s*$/i, "").trim();
  }
  function audioIcon(muted = false) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 9v6h4.2l5.1 4.1V4.9L7.7 9H3.5Z"/><path d="M16 9.1a4.2 4.2 0 0 1 0 5.8"/>${muted ? `<path d="m17.3 9.1 4.1 5.8m0-5.8-4.1 5.8"/>` : `<path d="M18.8 6.4a8.2 8.2 0 0 1 0 11.2"/>`}</svg>`;
  }
  function titleSizeClass(value, threshold = 38) { return clean(value).length > threshold ? " long-title" : ""; }
  function displayTitle(value, limit = 76) {
    const title = clean(value).replace(/\s+/g, " ");
    if (title.length <= limit) return title;
    const cut = title.slice(0, limit - 1), boundary = cut.lastIndexOf(" ");
    return `${(boundary > limit * .58 ? cut.slice(0, boundary) : cut).trimEnd()}…`;
  }
  function dateOf(value) {
    if (!value) return null;
    // Some older archive rows used `04-Dec-26 03:17:02` instead of ISO-8601.
    const legacy = String(value).match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    let date;
    if (legacy) {
      const month = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(legacy[2].toLowerCase());
      let year = Number(legacy[3]);
      if (year < 100) year += year < 70 ? 2000 : 1900;
      if (month >= 0) date = new Date(year, month, Number(legacy[1]), Number(legacy[4]), Number(legacy[5]), Number(legacy[6] || 0));
    } else date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  function numeric(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }
  function durationMs(value) {
    if (value === null || value === undefined) return null;
    const text = String(value).replace(/[`*_~]/g, "").trim();
    const unit = text.match(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?|h|hours?)\b/i);
    if (unit) {
      const amount = Number(unit[1]), suffix = unit[2].toLowerCase();
      if (suffix.startsWith("ms")) return amount;
      if (suffix.startsWith("s")) return amount * 1000;
      if (suffix.startsWith("m")) return amount * 60000;
      return amount * 3600000;
    }
    const clock = text.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/);
    if (!clock) return null;
    return ((Number(clock[1] || 0) * 60 + Number(clock[2])) * 60 + Number(clock[3])) * 1000;
  }
  function embedTrackDuration(sourceEmbed) {
    const fields = Array.isArray(sourceEmbed?.fields) ? sourceEmbed.fields : [];
    const durationLabels = /^(duration|track duration|song duration|length|tagal|duración|duracao|durée|dauer|durata|長さ|再生時間)$/i;
    const field = fields.find(entry => durationLabels.test(clean(entry?.name)));
    return field ? durationMs(field.value) : null;
  }
  function normalize(raw, source = state.source) {
    const title = clean(raw.title || raw.trackTitle || raw.name) || "Unknown track";
    const artist = normalizeArtistName(raw.artist || raw.author || raw.trackArtist) || "Unknown artist";
    const listenedMs = numeric(raw.listenedMs) ?? (numeric(raw.listenedMinutes) === null ? null : numeric(raw.listenedMinutes) * 60000);
    const uri = clean(raw.uri || raw.url || raw.trackUrl);
    const genres = Array.isArray(raw.genres) ? raw.genres : (raw.genre ? [raw.genre] : []);
    const sourceEmbed = raw.sourceEmbed || {};
    const trackDurationMs = numeric(raw.trackDurationMs) ?? numeric(raw.durationMs) ?? embedTrackDuration(sourceEmbed);
    const durationForSummary = source === "legacy" ? (trackDurationMs ?? listenedMs) : (listenedMs ?? trackDurationMs);
    const artwork = clean(raw.artworkUrl || raw.thumbnailUrl || raw.imageUrl || raw.artistImageUrl
      || sourceEmbed.thumbnailUrl || sourceEmbed.imageUrl);
    const playedAt = dateOf(raw.playedAt || raw.timestamp || raw.createdAt);
    return {
      id: clean(raw.eventId), date: playedAt, guild: clean(raw.guildId || raw.serverId || raw.archiveChannelGuildId),
      guildName: clean(raw.guildName || raw.archiveChannelGuildName),
      guildIconUrl: clean(raw.guildIconUrl || raw.archiveChannelGuildIconUrl),
      user: clean(raw.userId || raw.requesterId), userName: clean(raw.userName || raw.requesterName || raw.username),
      avatarUrl: clean(raw.userAvatarUrl || raw.requesterAvatarUrl || raw.avatarUrl), title, artist, uri,
      key: `${artist.toLocaleLowerCase()}\u0000${title.toLocaleLowerCase()}\u0000${uri ? "" : ""}`,
      minutes: durationForSummary === null ? null : durationForSummary / 60000, trackDurationMs,
      durationMs: trackDurationMs, genres: genres.map(clean).filter(Boolean),
      artwork, imageUrl: clean(raw.artistImage || raw.artistImageUrl || ""),
      source,
    };
  }
  function trackGenreKey(artist, title) {
    const normalizePart = value => clean(value).normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
    return `${normalizePart(normalizeArtistName(artist))}\u0000${normalizePart(title)}`;
  }
  function parseJsonl(text, source = state.source) {
    const rows = [];
    let invalid = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const raw = JSON.parse(line);
        if (raw && typeof raw === "object" && !Array.isArray(raw)) rows.push(normalize(raw, source));
        else invalid++;
      } catch { invalid++; }
    }
    return { rows, invalid };
  }
  function dedupe(rows) {
    const seen = new Set();
    return rows.filter((row, index) => {
      const key = row.id || `row:${index}:${row.date?.toISOString() || "undated"}:${row.guild}:${row.user}:${row.title}:${row.artist}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function mergePlayRows(rows) {
    const unique = dedupe(rows), playerRows = unique.filter(row => row.source === "player");
    const identity = row => `${row.guild}\u0000${row.user}\u0000${row.uri || `${row.artist.toLocaleLowerCase()}\u0000${row.title.toLocaleLowerCase()}`}`;
    const playerTimes = new Map();
    for (const row of playerRows) {
      const key = identity(row), times = playerTimes.get(key) || [];
      if (row.date) times.push(row.date.getTime());
      playerTimes.set(key, times);
    }
    // A Discord enqueue/start embed can land a few seconds before the actual
    // player event. Keep both source files untouched, but count the player
    // event (which has measured listening time) instead of its matching embed.
    const notDuplicate = row => {
      if (row.source === "player" || !row.date) return true;
      return !(playerTimes.get(identity(row)) || []).some(time => Math.abs(time - row.date.getTime()) <= 10000);
    };
    return unique.filter(notDuplicate);
  }
  function fmtDate(date) { return date ? dateFormatter.format(date) : "Date unavailable"; }
  function fmtShortDate(date) {
    if (!date) return "—";
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
  }
  function fmtMinutes(minutes, decimals = 0) {
    if (!Number.isFinite(minutes)) return "—";
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(Math.ceil(minutes));
  }
  function fmtListenTime(minutes) {
    if (!Number.isFinite(minutes) || minutes <= 0) return minutes === 0 ? "0 min" : "—";
    const total = Math.ceil(minutes);
    const days = Math.floor(total / 1440), hours = Math.floor((total % 1440) / 60), mins = total % 60;
    if (days) return `${days}d ${hours}h`;
    if (hours) return `${hours}h ${mins}m`;
    return `${mins} min`;
  }
  function periodText(value) {
    if (value.startsWith("year:")) return value.slice(5);
    if (value.startsWith("month:")) {
      const [year, month] = value.slice(6).split("-").map(Number);
      return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
    }
    return "All time";
  }
  function makePeriodOptions(rows) {
    const dates = rows.map(row => row.date).filter(Boolean);
    const months = [...new Set(dates.map(date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`))].sort().reverse();
    const years = [...new Set(dates.map(date => String(date.getFullYear())))].sort().reverse();
    const options = new Set(["all", ...years.map(year => `year:${year}`), ...months.map(value => `month:${value}`)]);
    let requested = state.requestedPeriod;
    if (!requested && years.length) requested = `year:${years[0]}`;
    state.period = options.has(requested) ? requested : "all";
  }
  function updateUrl() {
    const next = new URL(window.location.href);
    for (const key of ["server", "user", "member", "period", "source", "serverName", "server_name", "serverIcon", "server_icon", "userName", "username", "userAvatar", "avatar"]) next.searchParams.delete(key);
    if (state.server) next.searchParams.set("server", state.server);
    if (state.user) next.searchParams.set("user", state.user);
    if (!state.user && state.server && state.listenerUser) next.searchParams.set("member", state.listenerUser);
    if (state.period !== "all") next.searchParams.set("period", state.period);
    history.replaceState(null, "", next);
  }
  function sharedViewUrl() {
    const next = new URL(window.location.href);
    for (const key of ["owner", "shared", "server", "user", "member", "period", "source", "serverName", "server_name", "serverIcon", "server_icon", "userName", "username", "userAvatar", "avatar"])
      next.searchParams.delete(key);
    if (state.server) {
      next.searchParams.set("server", state.server);
      const serverName = state.serverName || state.serverMetadata[state.server]?.name || commonValue(state.lastStats?.rows || [], "guildName");
      if (serverName) next.searchParams.set("serverName", serverName);
    }
    if (state.user) {
      next.searchParams.set("user", state.user);
      const userName = state.userName || state.userMetadata[state.user]?.name || commonValue(state.lastStats?.rows || [], "userName");
      if (userName) next.searchParams.set("userName", userName);
    }
    if (state.period !== "all") next.searchParams.set("period", state.period);
    next.searchParams.set("shared", "1");
    return next.href;
  }
  function sharedProfileDescription() {
    const rows = state.lastStats?.rows || [];
    if (state.user) {
      const name = state.userName || state.userMetadata[state.user]?.name || commonValue(rows, "userName") || "this listener";
      const server = state.server ? (state.serverName || state.serverMetadata[state.server]?.name || commonValue(rows, "guildName")) : "";
      return `You are viewing ${name}’s ${server ? `listening story in ${server}` : "personal listening story"}.`;
    }
    if (state.server) {
      const name = state.serverName || state.serverMetadata[state.server]?.name || commonValue(rows, "guildName") || "this server";
      return `You are viewing ${name}’s listening story.`;
    }
    return "You are viewing this global listening story.";
  }
  async function shareCurrentView() {
    const url = sharedViewUrl();
    const title = "Afterglow · a listening story";
    const text = sharedProfileDescription();
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); setStatus("Shared listening story."); return; }
      catch (error) { if (error?.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); setStatus("Shared view link copied. Recipients will open this read-only profile."); }
    catch { setStatus(`Copy this shared view link: ${url}`); }
  }
  function setStatus(message) { el("scope-line").textContent = message; }

  function filteredRows() {
    return state.events.filter(row => {
      if (state.server && row.guild !== state.server) return false;
      if (state.user && row.user !== state.user) return false;
      if (state.period !== "all") {
        if (!row.date) return false;
        if (state.period.startsWith("year:") && String(row.date.getFullYear()) !== state.period.slice(5)) return false;
        if (state.period.startsWith("month:")) {
          const key = `${row.date.getFullYear()}-${String(row.date.getMonth() + 1).padStart(2, "0")}`;
          if (key !== state.period.slice(6)) return false;
        }
      }
      return true;
    });
  }
  function summarize(rows) {
    const songs = new Map(), artists = new Map(), listeningDays = new Map(), dayParts = new Map([
      ["Late night", 0], ["Morning", 0], ["Afternoon", 0], ["Evening", 0]
    ]), months = new Map(), genres = new Map();
    let totalMinutes = 0, durationKnown = 0, first = null, genreCoverageMinutes = 0, genreCoveragePlays = 0;
    for (const row of rows) {
      const artistName = normalizeArtistName(row.artist) || "Unknown artist";
      const artistKey = artistName.toLocaleLowerCase();
      const songKey = `${artistKey}\u0000${row.title.toLocaleLowerCase()}`;
      let artist = artists.get(artistKey);
      if (!artist) artists.set(artistKey, artist = { name: artistName, plays: 0, minutes: 0, durationKnown: 0, tracks: new Map(), months: new Map(), days: new Set(), first: null, artwork: row.artwork, imageUrl: row.imageUrl });
      artist.plays++;
      if (!artist.artwork && row.artwork) artist.artwork = row.artwork;
      if (!artist.imageUrl && row.imageUrl) artist.imageUrl = row.imageUrl;
      if (row.minutes !== null) { artist.minutes += row.minutes; artist.durationKnown++; totalMinutes += row.minutes; durationKnown++; }
      const rowGenres = [...new Map((row.genres || []).map(name => [clean(name).toLowerCase(), clean(name)])).values()].filter(Boolean);
      if (rowGenres.length) {
        genreCoveragePlays++;
        if (row.minutes !== null) genreCoverageMinutes += row.minutes;
        for (const name of rowGenres) {
          const genreKey = name.toLowerCase();
          const genre = genres.get(genreKey) || { name, plays: 0, minutes: 0, durationKnown: 0, tracks: new Set() };
          genre.plays++;
          genre.tracks.add(songKey);
          if (row.minutes !== null) { genre.minutes += row.minutes; genre.durationKnown++; }
          genres.set(genreKey, genre);
        }
      }
      const track = artist.tracks.get(songKey) || { title: row.title, artist: artistName, plays: 0, minutes: 0, durationKnown: 0, first: null, days: new Map(), uri: row.uri, artwork: row.artwork };
      track.plays++;
      if (row.minutes !== null) { track.minutes += row.minutes; track.durationKnown++; }
      if (row.date) {
        if (!track.first || row.date < track.first) track.first = row.date;
        const day = `${row.date.getFullYear()}-${String(row.date.getMonth() + 1).padStart(2, "0")}-${String(row.date.getDate()).padStart(2, "0")}`;
        track.days.set(day, (track.days.get(day) || 0) + 1);
        const listeningDay = listeningDays.get(day) || { day, minutes: 0, plays: 0, tracks: new Map() };
        listeningDay.plays++;
        if (row.minutes !== null) listeningDay.minutes += row.minutes;
        const dayTrack = listeningDay.tracks.get(songKey) || { title: row.title, artist: artistName, minutes: 0, plays: 0, uri: row.uri, artwork: row.artwork };
        dayTrack.plays++;
        if (row.minutes !== null) dayTrack.minutes += row.minutes;
        listeningDay.tracks.set(songKey, dayTrack);
        listeningDays.set(day, listeningDay);
        if (!artist.first || row.date < artist.first) artist.first = row.date;
        artist.days.add(day);
        const month = day.slice(0, 7);
        const artistMonth = artist.months.get(month) || { minutes: 0, plays: 0 };
        artistMonth.plays++;
        if (row.minutes !== null) artistMonth.minutes += row.minutes;
        artist.months.set(month, artistMonth);
        const monthData = months.get(month) || { artists: new Map(), plays: 0 };
        const member = monthData.artists.get(artistKey) || { name: artistName, plays: 0, minutes: 0 };
        member.plays++;
        if (row.minutes !== null) member.minutes += row.minutes;
        monthData.artists.set(artistKey, member);
        monthData.plays++;
        months.set(month, monthData);
        if (!first || row.date < first) first = row.date;
        const hour = row.date.getHours();
        const part = hour < 6 ? "Late night" : hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
        dayParts.set(part, dayParts.get(part) + 1);
      }
      artist.tracks.set(songKey, track);
      songs.set(songKey, track);
    }
    const byPlays = (a, b) => b.plays - a.plays || b.minutes - a.minutes || a.title.localeCompare(b.title);
    const songRank = "plays";
    const artistRank = "minutes";
    const songCompare = songRank === "minutes" ? (a,b) => b.minutes - a.minutes || byPlays(a,b) : byPlays;
    const artistCompare = artistRank === "plays" ? (a,b) => b.plays - a.plays || b.minutes - a.minutes || a.name.localeCompare(b.name)
      : (a,b) => b.minutes - a.minutes || b.plays - a.plays || a.name.localeCompare(b.name);
    const artistValues = [...artists.values()].map(item => ({ ...item, streak: maxStreak(item.days), peakMonth: [...item.months.entries()].sort((a,b) => b[1].minutes - a[1].minutes || b[1].plays - a[1].plays)[0] || null }));
    return {
      rows, songs: [...songs.values()].sort(songCompare), artists: artistValues.sort(artistCompare), totalMinutes,
      uniqueTracks: songs.size, uniqueArtists: artists.size, durationKnown, first, dayParts, listeningDays, months,
      genres: [...genres.values()].map(genre => ({ ...genre, uniqueTracks: genre.tracks.size }))
        .sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.name.localeCompare(b.name)),
      genreCoverageMinutes, genreCoveragePlays
    };
  }
  function summarizeUsers(rows) {
    const users = new Map();
    for (const row of rows) {
      if (!row.user) continue;
      let item = users.get(row.user);
      if (!item) {
        const cached = state.userMetadata[row.user] || {}, member = cached.servers?.[state.server] || {};
        item = { id: row.user, name: row.userName || member.name || cached.name || `Listener ${row.user.slice(-4)}`,
          avatarUrl: row.avatarUrl || member.avatarUrl || cached.avatarUrl || "", plays: 0, minutes: 0, uniqueTracks: new Set() };
        users.set(row.user, item);
      }
      item.plays++;
      if (row.minutes !== null) item.minutes += row.minutes;
      item.uniqueTracks.add(row.key);
    }
    return [...users.values()].map(user => ({ ...user, uniqueTracks: user.uniqueTracks.size }))
      .sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.name.localeCompare(b.name));
  }
  function summarizeServers(rows) {
    const servers = new Map();
    for (const row of rows) {
      if (!row.guild) continue;
      const cached = state.serverMetadata[row.guild] || {};
      let server = servers.get(row.guild);
      if (!server) servers.set(row.guild, server = {
        id: row.guild,
        name: row.guildName || cached.name || `Server ${row.guild.slice(-4)}`,
        iconUrl: row.guildIconUrl || cached.iconUrl || "",
        plays: 0, minutes: 0, uniqueTracks: new Set()
      });
      if (!server.iconUrl) server.iconUrl = row.guildIconUrl || cached.iconUrl || "";
      if ((!server.name || /^Server \d+$/.test(server.name)) && row.guildName) server.name = row.guildName;
      server.plays++;
      if (row.minutes !== null) server.minutes += row.minutes;
      server.uniqueTracks.add(row.key);
    }
    return [...servers.values()].map(server => ({ ...server, uniqueTracks: server.uniqueTracks.size }))
      .sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.name.localeCompare(b.name));
  }
  function maxStreak(days) {
    const ordered = [...days].sort();
    let max = ordered.length ? 1 : 0, run = max;
    for (let i = 1; i < ordered.length; i++) {
      const prev = new Date(`${ordered[i - 1]}T00:00:00`), next = new Date(`${ordered[i]}T00:00:00`);
      const diff = Math.round((next - prev) / 86400000);
      run = diff === 1 ? run + 1 : 1;
      max = Math.max(max, run);
    }
    return max;
  }
  function monthLabel(key) {
    const [year, month] = key.split("-").map(Number);
    return monthFormatter.format(new Date(year, month - 1, 1));
  }
  function topArtistForMonth(data) {
    return [...data.artists.values()].sort((a,b) => b.minutes - a.minutes || b.plays - a.plays)[0];
  }
  function peakSongDay(song) {
    const sorted = [...song.days.entries()].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (!sorted.length) return null;
    const [day, count] = sorted[0];
    return { date: new Date(`${day}T12:00:00`), count };
  }

  function render(rows) {
    const stats = summarize(rows);
    state.lastStats = stats;
    el("dashboard").hidden = !state.loaded || !state.viewerOpen;
    el("story-launch").hidden = !state.loaded || !rows.length;
    if (!state.loaded) return;
    if (!rows.length) {
      const message = `No plays match ${scopeDescription()}. Load a different archive or adjust the URL filters.`;
      setStatus(message);
      el("dashboard").classList.add("no-matches");
      el("no-results").textContent = message;
      el("no-results").hidden = false;
      stopStoryTrack();
      state.soundtrackEnabled = false;
      el("fullscreen-toggle").setAttribute("aria-pressed", "false");
      state.viewerOpen = false;
      el("story-launch").hidden = true;
      return;
    }
    el("dashboard").classList.remove("no-matches");
    el("no-results").hidden = true;
    setStatus(`${rows.length.toLocaleString()} plays · ${scopeDescription()}${state.invalidRows ? ` · ${state.invalidRows} unreadable rows skipped` : ""}`);
    el("shared-view-note").hidden = !state.sharedView;
    if (state.sharedView) el("shared-view-note").textContent = sharedProfileDescription();
    renderStories(stats);
  }
  function scopeDescription() {
    const parts = [];
    if (state.server) parts.push(`server ${state.server}`);
    if (state.user) parts.push(`user ${state.user}`);
    parts.push(periodText(state.period));
    return parts.join(" · ");
  }
  function commonValue(rows, field) {
    const counts = new Map();
    for (const row of rows) {
      const value = clean(row[field]);
      if (value) counts.set(value, (counts.get(value) || 0) + 1);
    }
    return [...counts.entries()].sort((a,b) => b[1] - a[1])[0]?.[0] || "";
  }
  function defaultDiscordAvatar(userId) {
    try { return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(userId) >> 22n) % 6n)}.png`; }
    catch { return ""; }
  }
  function identityBadge(stats) {
    if (state.user) {
      const id = state.user;
      const cached = state.userMetadata[id] || {}, serverMember = cached.servers?.[state.server] || {};
      const name = state.userName || serverMember.name || cached.name || commonValue(stats.rows, "userName") || "Listener";
      const avatar = state.userAvatar || serverMember.avatarUrl || cached.avatarUrl || commonValue(stats.rows, "avatarUrl") || defaultDiscordAvatar(id);
      return `<div class="identity-badge"><img class="identity-avatar" src="${escapeHtml(avatar)}" alt=""><span><b>${escapeHtml(name)}</b></span></div>`;
    }
    if (state.server) {
      const id = state.server;
      const cached = state.serverMetadata[id] || {};
      const name = state.serverName || cached.name || commonValue(stats.rows, "guildName") || "Server";
      const icon = state.serverIcon || cached.iconUrl || commonValue(stats.rows, "guildIconUrl");
      const initial = [...name][0]?.toUpperCase() || "S";
      return `<div class="identity-badge">${icon ? `<img class="identity-avatar identity-server-icon" src="${escapeHtml(icon)}" alt="">` : `<span class="identity-avatar identity-server-fallback">${escapeHtml(initial)}</span>`}<span><b>${escapeHtml(name)}</b></span></div>`;
    }
    return "";
  }

  function renderStories(stats) {
    const topSong = stats.songs[0];
    const firstSong = [...stats.songs].filter(song => song.first).sort((a,b) => a.first - b.first)[0] || topSong;
    const topArtists = stats.artists.slice(0,5);
    const revealSongs = [...stats.songs].sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.title.localeCompare(b.title));
    const periodName = periodText(state.period);
    const yearText = state.period.startsWith("year:") ? state.period.slice(5)
      : state.period.startsWith("month:") ? state.period.slice(6,10) : periodName;
    const stories = [];
    const durationForTrack = uri => stats.rows.find(row => uri && row.uri === uri && row.durationMs)?.durationMs || null;
    const push = (kind, title, uri, html, rank = 0) => stories.push({ kind, title, trackUri: uri || "", durationMs: durationForTrack(uri), html, rank });
    const topTrackImage = topSong ? trackArtwork(topSong) : "";
    const introTrackImage = firstSong ? trackArtwork(firstSong) : "";
    push("cover", "Your year in color", firstSong?.uri,
      `<div class="story-content"><div class="cover-year anim-in">${escapeHtml(yearText)}</div><h2 class="cover-title anim-in anim-delay-1">Your sound,<br><span>in full color.</span></h2><div class="cover-stats anim-in anim-delay-2"><div><b>${fmtListenTime(stats.totalMinutes)}</b><span>listening</span></div><div><b>${stats.uniqueTracks.toLocaleString()}</b><span>tracks</span></div><div><b>${stats.uniqueArtists.toLocaleString()}</b><span>artists</span></div></div></div><div class="story-orbit"></div>`);
    // The opening chapter is one listening moment: keep the same track alive
    // across cover, minutes, and first-track slides rather than restarting it.
    push("minutes", "Time in music", firstSong?.uri,
      `<div class="story-blob" style="--blob:#c7b9ff"></div><div class="story-content"><p class="story-copy anim-in">You spent</p><div class="story-number anim-in anim-delay-1">${escapeHtml(fmtListenTime(stats.totalMinutes))}</div><h2 class="story-title anim-in anim-delay-2">with your<br><em>soundtrack.</em></h2><p class="story-copy anim-in anim-delay-3">${fmtMinutes(stats.totalMinutes,1)} known minutes across ${stats.rows.length.toLocaleString()} plays.</p><p class="story-small anim-in anim-delay-4">${stats.durationKnown.toLocaleString()} plays include recorded listening time. Plays without duration still count in the rest of your story.</p></div><div class="story-orbit"></div>`);
    push("first", "The first track", firstSong?.uri,
      `<div class="story-blob" style="--blob:#ffcb35"></div>${introTrackImage ? `<img class="track-cover anim-in" src="${escapeHtml(introTrackImage)}" alt="Track cover">` : ""}<div class="story-content"><p class="story-copy anim-in">First song in this chapter</p><h2 class="story-title anim-in anim-delay-1">${escapeHtml(firstSong?.title || "No dated track found")}</h2><p class="story-copy anim-in anim-delay-2">${escapeHtml(firstSong?.artist || "")}</p><p class="story-small anim-in anim-delay-3">${firstSong?.first ? `First played ${escapeHtml(fmtDate(firstSong.first))} · ${firstSong.plays} plays in this period.` : "This archive has no usable play dates."}</p></div>`);
    const firstRevealSong = revealSongs[Math.min(5, revealSongs.length) - 1] || topSong;
    push("song-intro", "Your top five songs", firstRevealSong?.uri,
      `<div class="song-reveal-disc"></div><div class="story-content"><p class="story-copy anim-in">Your top five songs</p><h2 class="story-title anim-in anim-delay-1">Five tracks.<br><em>One soundtrack.</em></h2><p class="story-copy anim-in anim-delay-2">Ranked by minutes listened. Let’s count them down.</p></div>`);
    for (let rank = Math.min(5, revealSongs.length); rank >= 1; rank--) {
      const song = revealSongs[rank - 1], peak = peakSongDay(song), cover = trackArtwork(song);
      const minutesLeader = rank === 1;
      push("song-reveal", song.title, song.uri,
        `<div class="song-reveal-disc"></div>${cover ? `<img class="track-cover ${minutesLeader ? "minutes-song-cover" : ""} anim-in" src="${escapeHtml(cover)}" alt="Track cover">` : ""}${minutesLeader ? "" : `<div class="song-reveal-rank anim-in">NO. ${String(rank).padStart(2,"0")}</div>`}<div class="story-content ${minutesLeader ? "minutes-song-content" : ""}">${minutesLeader ? `<p class="minutes-song-kicker anim-in">YOUR LONGEST LISTEN</p>` : ""}<h2 class="story-title${titleSizeClass(song.title)} anim-in anim-delay-1" title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,126))}</h2><p class="story-copy anim-in anim-delay-2">${escapeHtml(displayTitle(song.artist,58))}</p><div class="song-reveal-stat anim-in anim-delay-3">${fmtMinutes(song.minutes,1)} <small>minutes</small></div><div class="song-details anim-in anim-delay-4"><div class="song-detail"><b>${song.plays.toLocaleString()}</b>plays</div><div class="song-detail"><b>${escapeHtml(song.first ? fmtDate(song.first) : "—")}</b>first played</div><div class="song-detail"><b>${escapeHtml(peak ? fmtDate(peak.date) : "—")}</b>peak day${peak ? ` · ${peak.count}×` : ""}</div></div></div>`, rank);
    }
    const songRows = stats.songs.slice(0,15).map((song,index) => `<div class="story-rank-row anim-in"><b>${String(index+1).padStart(2,"0")}</b><span title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,66))}<br><small>${escapeHtml(song.artist)}</small></span><small>${song.plays}×</small></div>`).join("");
    // This list gets its own soundtrack when a sixth track exists. With five
    // or fewer songs, reuse #1 so playback continues from the previous reveal.
    const topSixSong = stats.songs[5] || topSong;
    push("song-list", "Top songs · 1–15", topSixSong?.uri,
      `<div class="story-content"><p class="story-copy anim-in">Ranked by play count</p><h2 class="story-title anim-in anim-delay-1">Top songs <em>1–15</em></h2><div class="story-long-list">${songRows || `<p class="story-small">No tracks found in this period.</p>`}</div></div>`);
    const firstArtistReveal = topArtists[topArtists.length - 1];
    push("artist-intro", "Your top five artists", firstArtistReveal ? artistTrack(firstArtistReveal)?.uri : topSong?.uri,
      `<div class="artist-intro-art"><span>05</span><span>04</span><span>03</span><span>02</span><span>01</span></div><div class="story-content"><h2 class="story-title anim-in">You listened to<br><em>${stats.uniqueArtists.toLocaleString()} artists.</em></h2><p class="artist-intro-line anim-in anim-delay-1">Here are your <strong>top five.</strong></p></div>`);
    for (let rank = topArtists.length; rank >= 1; rank--) {
      const artist = topArtists[rank - 1];
      const track = artistTrack(artist);
      const peakMonth = artist.peakMonth ? monthLabel(artist.peakMonth[0]) : "—";
      const photo = artist.imageUrl || "";
      const fallbackPhoto = trackArtwork(track);
      const minutesLeader = rank === 1;
      const minutesTracks = [...(artist.tracks?.values?.() || [])]
        .sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.title.localeCompare(b.title)).slice(0,3);
      const minutesTrackRows = minutesTracks.map((song,index) => `<div class="artist-minute-track"><span>${String(index + 1).padStart(2,"0")}</span><b title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,52))}</b><small>${fmtMinutes(song.minutes,1)}m</small></div>`).join("");
      push("artist", artist.name, track?.uri,
        `<img class="artist-portrait ${minutesLeader ? "artist-minutes-portrait" : ""}" ${photo ? `src="${escapeHtml(photo)}"` : ""} data-artist-name="${escapeHtml(artist.name)}" data-fallback-url="${escapeHtml(fallbackPhoto)}" alt="Portrait of ${escapeHtml(artist.name)}"><div class="artist-portrait-fallback">${escapeHtml([...artist.name][0]?.toUpperCase() || "♫")}</div><div class="artist-reveal-ring"></div>${minutesLeader ? "" : `<div class="artist-reveal-rank anim-in">NO. ${String(rank).padStart(2,"0")}</div>`}<div class="story-content ${minutesLeader ? "artist-minutes-content" : ""}">${minutesLeader ? `<p class="artist-minutes-kicker anim-in">THE ARTIST YOU SPENT THE MOST TIME WITH</p>` : ""}<h2 class="story-title${titleSizeClass(artist.name)} anim-in anim-delay-1">${escapeHtml(displayTitle(artist.name,126))}</h2><p class="artist-minutes-big anim-in anim-delay-2">${fmtMinutes(artist.minutes,1)} MINUTES</p>${minutesLeader ? `<div class="artist-minute-tracks anim-in anim-delay-3">${minutesTrackRows || `<span class="story-small">No track details available.</span>`}</div><div class="artist-minute-facts anim-in anim-delay-4"><span>First stream<b>${escapeHtml(fmtDate(artist.first))}</b></span><span>Peak month<b>${escapeHtml(peakMonth)}</b></span><span>Streak<b>${artist.streak} day${artist.streak === 1 ? "" : "s"}</b></span></div>` : `<div class="artist-facts anim-in anim-delay-3"><div>Top track<b>${escapeHtml(displayTitle(track?.title || "—",58))}</b></div><div>First stream<b>${escapeHtml(fmtDate(artist.first))}</b></div><div>Peak month<b>${escapeHtml(peakMonth)}</b></div><div>Longest streak<b>${artist.streak} day${artist.streak === 1 ? "" : "s"}</b></div></div>`}</div>`, rank);
    }
    const artistRows = stats.artists.slice(0,15).map((artist,index) => `<div class="story-rank-row anim-in"><b>${String(index+1).padStart(2,"0")}</b><span>${escapeHtml(displayTitle(artist.name,48))}</span><small>${fmtMinutes(artist.minutes,0)}m</small></div>`).join("");
    push("artist-list", "Top artists · 1–15", topArtists[0] ? artistTrack(topArtists[0])?.uri : topSong?.uri,
      `<div class="story-content"><p class="story-copy anim-in">Ranked by minutes listened</p><h2 class="story-title anim-in anim-delay-1">Top artists <em>1–15</em></h2><div class="story-long-list">${artistRows || `<p class="story-small">No artists found in this period.</p>`}</div></div>`);
    if (state.server && !state.user) {
      const topUsers = summarizeUsers(stats.rows).slice(0,5);
      const usersRows = topUsers.map((user,index) => `<div class="server-user-row anim-in anim-delay-${Math.min(index,4)}"><span class="server-user-rank">${String(index+1).padStart(2,"0")}</span>${user.avatarUrl ? `<img src="${escapeHtml(user.avatarUrl)}" alt="">` : `<i>${escapeHtml([...user.name][0]?.toUpperCase() || "♪")}</i>`}<span class="server-user-name">${escapeHtml(displayTitle(user.name,32))}<small>${user.plays.toLocaleString()} plays · ${user.uniqueTracks.toLocaleString()} tracks</small></span><b>${fmtMinutes(user.minutes,0)}m</b></div>`).join("");
      push("server-listeners", "Top listeners in this server", topSong?.uri,
        `<div class="story-content"><p class="story-copy anim-in">The people behind the play button</p><h2 class="story-title anim-in anim-delay-1">Top listeners<br><em>in this server.</em></h2><div class="server-users-list">${usersRows || `<p class="story-small">Listener IDs weren’t recorded for these plays.</p>`}</div></div><div class="server-user-orbit"></div>`);
    }
    if (state.user && !state.server) {
      const topServers = summarizeServers(stats.rows).slice(0,5);
      const serverRows = topServers.map((server,index) => `<div class="server-user-row anim-in anim-delay-${Math.min(index,4)}"><span class="server-user-rank">${String(index+1).padStart(2,"0")}</span>${server.iconUrl ? `<img src="${escapeHtml(server.iconUrl)}" alt="">` : `<i>${escapeHtml([...server.name][0]?.toUpperCase() || "♪")}</i>`}<span class="server-user-name">${escapeHtml(displayTitle(server.name,34))}<small>${server.plays.toLocaleString()} plays · ${server.uniqueTracks.toLocaleString()} tracks</small></span><b>${fmtMinutes(server.minutes,0)}m</b></div>`).join("");
      push("personal-servers", "Top servers", topSong?.uri,
        `<div class="story-content"><p class="story-copy anim-in">The communities in your soundtrack</p><h2 class="story-title anim-in anim-delay-1">Your top<br><em>servers.</em></h2><div class="server-users-list personal-servers-list">${serverRows || `<p class="story-small">Server details weren’t recorded for these plays.</p>`}</div></div><div class="server-user-orbit"></div>`);
    }
    const replayTracks = [...stats.songs].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes).slice(0,3);
    const replayArtists = [...stats.artists].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes).slice(0,3);
    const firstReplayReveal = replayTracks[replayTracks.length - 1];
    push("repeat-intro", "On repeat", firstReplayReveal?.uri,
      `<div class="repeat-loop"></div><div class="story-content"><p class="story-copy anim-in">The tracks and artists you returned to most</p><h2 class="story-title anim-in anim-delay-1">On<br><em>repeat.</em></h2><p class="story-copy anim-in anim-delay-2">Your top three loops, first the songs, then the artists.</p></div>`);
    for (let rank = replayTracks.length; rank >= 1; rank--) {
      const song = replayTracks[rank - 1], cover = trackArtwork(song);
      if (rank === 1) {
        push("repeat-track-hero", "Most replayed song · 1", song.uri,
          `<div class="repeat-hero-glow"></div><div class="story-content repeat-hero-content"><p class="repeat-tease">${typewriterMarkup("Of all the songs you played,\none kept calling you back")}</p><p class="repeat-hero-overline">YOUR MOST REPLAYED TRACK</p><div class="repeat-hero-feature">${cover ? `<div class="repeat-album-frame"><img src="${escapeHtml(cover)}" alt="Album cover for ${escapeHtml(song.title)}"></div>` : `<div class="repeat-album-frame repeat-album-placeholder" aria-hidden="true">♫</div>`}<div class="repeat-hero-text"><h2 class="repeat-hero-title${titleSizeClass(song.title,46)}" title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,150))}</h2><p class="repeat-hero-artist">${escapeHtml(song.artist)}</p></div><div class="repeat-hero-stats"><div class="repeat-stat-primary"><b>${song.plays.toLocaleString()}</b><span>plays</span></div><div class="repeat-stat-secondary"><b>${fmtMinutes(song.minutes,1)}</b><span>minutes</span></div></div></div></div>`);
      } else {
        push("repeat-track", `Most replayed song · ${rank}`, song.uri,
          `${cover ? `<img class="repeat-artwork" src="${escapeHtml(cover)}" alt="">` : ""}<div class="repeat-loop"></div><div class="story-content"><p class="story-copy anim-in">Most replayed song · ${rank} of 3</p><h2 class="story-title${titleSizeClass(song.title)} anim-in anim-delay-1" title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,126))}</h2><p class="story-copy anim-in anim-delay-2">${escapeHtml(displayTitle(song.artist,80))}</p><div class="repeat-play-count anim-in anim-delay-3">${song.plays.toLocaleString()}<small> plays</small></div><p class="story-small anim-in anim-delay-4">${fmtMinutes(song.minutes,1)} minutes listened</p></div>`);
      }
    }
    for (let rank = replayArtists.length; rank >= 1; rank--) {
      const artist = replayArtists[rank - 1];
      const track = artistTrack(artist);
      if (rank === 1) {
        const artistTracks = [...(artist.tracks?.values?.() || [])].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes || a.title.localeCompare(b.title)).slice(0,3);
        const portrait = artist.imageUrl || trackArtwork(track);
        const artistTrackRows = artistTracks.map((song,index) => `<div class="artist-repeat-track-row"><span>${String(index + 1).padStart(2,"0")}</span><b title="${escapeHtml(song.title)}">${escapeHtml(displayTitle(song.title,56))}</b><small>${song.plays.toLocaleString()}×</small></div>`).join("");
        push("repeat-artist-hero", "Most replayed artist · 1", artistTracks[0]?.uri || track?.uri,
          `<div class="repeat-hero-glow"></div><div class="story-content repeat-hero-content artist-repeat-hero-content"><p class="repeat-tease">${typewriterMarkup("Among the artists you listen to,\none keeps finding its way back")}</p><p class="repeat-hero-overline">YOUR MOST REPLAYED ARTIST</p><div class="artist-repeat-feature"><div class="artist-repeat-portrait">${portrait ? `<img src="${escapeHtml(portrait)}" alt="Portrait of ${escapeHtml(artist.name)}">` : `<span>${escapeHtml([...artist.name][0]?.toUpperCase() || "♫")}</span>`}</div><div class="artist-repeat-heading"><h2 class="artist-repeat-title${titleSizeClass(artist.name,44)}">${escapeHtml(displayTitle(artist.name,110))}</h2></div><div class="repeat-hero-stats artist-repeat-stats"><div class="repeat-stat-primary"><b>${artist.plays.toLocaleString()}</b><span>plays</span></div><div class="repeat-stat-secondary"><b>${fmtMinutes(artist.minutes,1)}</b><span>minutes</span></div></div><div class="artist-repeat-track-list">${artistTrackRows || `<p class="story-small">No track details available.</p>`}</div></div></div>`);
      } else {
        push("repeat-artist", `Most replayed artist · ${rank}`, track?.uri,
          `${artist.imageUrl || trackArtwork(track) ? `<img class="repeat-artwork" src="${escapeHtml(artist.imageUrl || trackArtwork(track))}" alt="">` : ""}<div class="repeat-loop"></div><div class="story-content"><p class="story-copy anim-in">Most replayed artist · ${rank} of 3</p><h2 class="story-title${titleSizeClass(artist.name)} anim-in anim-delay-1" title="${escapeHtml(artist.name)}">${escapeHtml(displayTitle(artist.name,126))}</h2><div class="repeat-play-count anim-in anim-delay-2">${artist.plays.toLocaleString()}<small> plays</small></div><p class="story-small anim-in anim-delay-3">${fmtMinutes(artist.minutes,1)} minutes · top track: <strong>${escapeHtml(displayTitle(track?.title || "—",80))}</strong></p></div>`);
      }
    }
    const monthRows = [...stats.months.entries()].sort((a,b) => a[0].localeCompare(b[0])).slice(state.period === "all" ? -12 : 0).map(([month,data]) => {
      const artist = topArtistForMonth(data);
      return `<div class="month-story-row"><small>${escapeHtml(monthLabel(month).toUpperCase())}</small><i></i><b>${escapeHtml(artist?.name || "—")}</b></div>`;
    }).join("");
    push("months", "Monthly evolution", topArtists[0] ? artistTrack(topArtists[0])?.uri : topSong?.uri,
      `<div class="story-content"><p class="story-copy anim-in">The artist in your no. 1 spot</p><h2 class="story-title anim-in anim-delay-1">Month<br>by <em>month.</em></h2><div class="month-story-list anim-in anim-delay-2">${monthRows || `<p class="story-small">Add dated plays to see your monthly artists.</p>`}</div></div><div class="story-orbit"></div>`);
    const dayTotal = [...stats.dayParts.values()].reduce((sum,value) => sum + value, 0) || 1;
    const dayRows = [...stats.dayParts.entries()].map(([name,value]) => `<div class="day-story-row"><span>${name}</span><div class="day-story-track"><span style="width:${(value/dayTotal*100).toFixed(1)}%"></span></div><b>${Math.round(value/dayTotal*100)}%</b></div>`).join("");
    push("day", "Audio day", topSong?.uri,
      `<div class="story-content"><p class="story-copy anim-in">Your listening has a clock.</p><h2 class="story-title anim-in anim-delay-1">A day in<br><em>your sound.</em></h2><div class="day-story-chart anim-in anim-delay-2">${dayRows}</div><p class="story-small anim-in anim-delay-3">The hour you press play most says a little something.</p></div><div class="story-blob" style="--blob:#f2f4db;top:68%;right:-44%;width:80%"></div>`);
    const peakListeningDay = [...stats.listeningDays.values()].filter(day => day.minutes > 0)
      .sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.day.localeCompare(b.day))[0];
    if (peakListeningDay) {
      const peakDate = new Date(`${peakListeningDay.day}T00:00:00`);
      const peakTracks = [...peakListeningDay.tracks.values()].sort((a,b) => b.minutes - a.minutes || b.plays - a.plays || a.title.localeCompare(b.title)).slice(0,3);
      const peakTrackRows = peakTracks.map((track,index) => `<div class="peak-day-track anim-in anim-delay-${index+1}"><b>${String(index+1).padStart(2,"0")}</b><span>${escapeHtml(track.title)}<small>${escapeHtml(track.artist)} · ${track.plays} play${track.plays === 1 ? "" : "s"}</small></span><strong>${fmtMinutes(track.minutes,1)}m</strong></div>`).join("");
      const peakDayUri = peakTracks[0]?.uri || topSong?.uri;
      push("peak-day", "Your biggest listening day", peakDayUri,
        `<div class="peak-day-orbit"></div><div class="story-content"><p class="peak-day-kicker anim-in">One day rose above the rest...</p><h2 class="story-title anim-in anim-delay-1">Your peak<br><em>listening day.</em></h2><div class="peak-day-date anim-in anim-delay-2">${escapeHtml(fmtDate(peakDate))}</div><div class="peak-day-summary anim-in anim-delay-3"><div class="peak-day-total"><b>${fmtMinutes(peakListeningDay.minutes,1)}</b><span>minutes listened</span></div><p class="peak-day-count">${peakListeningDay.plays.toLocaleString()} plays across ${peakListeningDay.tracks.size.toLocaleString()} unique songs</p></div><div class="peak-day-tracks"><p class="story-copy anim-in">Your top tracks that day</p>${peakTrackRows}</div></div>`);
    }
    if (stats.genres.length) {
      const genreRows = stats.genres.slice(0,5).map((genre,index) =>
        `<div class="story-rank-row anim-in anim-delay-${Math.min(index,4)}"><b>${String(index+1).padStart(2,"0")}</b><span>${escapeHtml(genre.name)}<small>${genre.plays.toLocaleString()} tagged plays · ${genre.uniqueTracks.toLocaleString()} tracks</small></span><small>${fmtMinutes(genre.minutes)}m</small></div>`).join("");
      const coverage = stats.totalMinutes > 0
        ? `${Math.round(stats.genreCoverageMinutes / stats.totalMinutes * 100)}% of known listening minutes matched to track genres`
        : `${Math.round(stats.genreCoveragePlays / Math.max(1,rows.length) * 100)}% of plays matched to track genres`;
      push("genres", "Genres in your tracks", topSong?.uri,
        `<div class="story-content"><p class="story-copy anim-in">Matched to recordings, not assumed from the artist.</p><h2 class="story-title anim-in anim-delay-1">More than<br><em>one sound.</em></h2><div class="story-long-list anim-in anim-delay-2">${genreRows}</div><p class="story-small genre-note anim-in anim-delay-3">A track can have several genres. Its full minutes count toward each one, so genre totals overlap.</p><p class="story-small genre-coverage anim-in anim-delay-4">${coverage}</p></div><div class="story-orbit"></div>`);
    }
    const finalArtistRows = Array.from({length:5},(_,index) => {
      const artist = stats.artists[index];
      return artist
        ? `<div class="final-row anim-in anim-delay-${Math.min(index,4)}"><b>${String(index+1).padStart(2,"0")}</b><span>${escapeHtml(artist.name)}</span><small>${fmtMinutes(artist.minutes)} MIN</small></div>`
        : `<div class="final-row final-row-empty" ${index || stats.artists.length ? "aria-hidden=\"true\"" : ""}><b></b><span>${!index && !stats.artists.length ? "No artists in this period." : ""}</span><small></small></div>`;
    }).join("");
    const finalSongRows = Array.from({length:5},(_,index) => {
      const song = stats.songs[index];
      return song
        ? `<div class="final-row anim-in anim-delay-${Math.min(index,4)}"><b>${String(index+1).padStart(2,"0")}</b><span>${escapeHtml(song.title)}<small>${escapeHtml(song.artist)}</small></span><small>${song.plays} PLAYS</small></div>`
        : `<div class="final-row final-row-empty" ${index || stats.songs.length ? "aria-hidden=\"true\"" : ""}><b></b><span>${!index && !stats.songs.length ? "No tracks in this period." : ""}</span><small></small></div>`;
    }).join("");
    push("final", "Your complete listening story", topSong?.uri,
      `<div class="final-summary"><div class="final-heading anim-in"><span>${escapeHtml(periodName.toUpperCase())} · YOUR LISTENING</span><h2>Your sound,<br><em>all together.</em></h2></div><div class="final-minutes anim-in anim-delay-1"><b>${escapeHtml(fmtListenTime(stats.totalMinutes))}</b><span>minutes listened</span></div><div class="final-facts anim-in anim-delay-2"><span><b>${stats.uniqueTracks.toLocaleString()}</b> tracks</span><span><b>${stats.uniqueArtists.toLocaleString()}</b> artists</span></div><div class="final-columns"><section><h3 class="anim-in anim-delay-2">TOP ARTISTS</h3>${finalArtistRows}</section><section><h3 class="anim-in anim-delay-3">TOP TRACKS</h3>${finalSongRows}</section></div><button class="closing-action closing-share anim-in anim-delay-4" type="button" data-share-story>Share ↗</button></div>`);
    const canSwitchProfile = !state.sharedView && state.profileChoices.length > 1;
    const profileSwitchHint = state.sharedView ? "Profile switching is disabled for shared links." : "No other profiles are available in this view.";
    push("closing", "That’s all, folks!", topSong?.uri,
      `<div class="closing-ornament" aria-hidden="true"><span></span><i>✦</i><span></span></div><div class="closing-content"><p class="closing-kicker anim-in">AFTERGLOW · ${escapeHtml(periodName.toUpperCase())}</p><h2 class="closing-title anim-in anim-delay-1">That’s all,<br><em>folks!</em></h2><div class="closing-actions anim-in anim-delay-2"><button class="closing-action closing-primary" type="button" data-replay-story>Replay story</button><button class="closing-action" type="button" data-view-profile title="${canSwitchProfile ? "Choose from this profile's user and server list." : escapeHtml(profileSwitchHint)}" ${canSwitchProfile ? "" : "disabled"}>View as another profile</button><button class="closing-action" type="button" data-download-all>Download all cards</button><button class="closing-action" type="button" data-share-story>Share story ↗</button><button class="closing-action closing-exit" type="button" data-exit-viewer>Exit viewer</button></div></div>`);
    state.stories = stories;
    state.currentStory = Math.min(state.currentStory, stories.length - 1);
    const badge = identityBadge(stats);
    el("story-track").innerHTML = stories.map((story,index) => `<article class="story-card theme-${story.kind}${story.rank ? ` rank-${story.rank}` : ""} ${index === state.currentStory ? "active" : ""}" data-story-index="${index}" aria-label="Story ${index + 1} of ${stories.length}: ${escapeHtml(story.title)}"><div class="story-topline"><span class="story-brand"><img src="assets/renzbot-mark-white.png" alt=""><span class="story-brand-name">afterglow<small>by Renz-bot</small></span></span><span class="story-card-tools"><span class="story-index">${String(index+1).padStart(2,"0")}</span><button class="story-mute-button" type="button" data-toggle-mute aria-label="${state.soundtrackMuted ? "Unmute soundtrack" : "Mute soundtrack"}" title="${state.soundtrackMuted ? "Unmute soundtrack" : "Mute soundtrack"}">${audioIcon(state.soundtrackMuted)}</button><button class="story-save-button" type="button" data-save-story="${index}" aria-label="Download this card as PNG" title="Download this card as PNG">↓</button></span></div>${story.html}${badge}</article>`).join("");
    el("story-current").textContent = String(state.currentStory+1).padStart(2,"0");
    el("story-total").textContent = ` / ${String(stories.length).padStart(2,"0")}`;
    el("story-progress").innerHTML = stories.map((_,index) => `<div class="progress-segment ${index < state.currentStory ? "done" : ""}"><span></span></div>`).join("");
    requestAnimationFrame(() => {
      const active = el("story-track").children[state.currentStory];
      active?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "center" });
      [...el("story-track").children].forEach(fitStoryCardText);
      animateCurrentStory();
      loadStoryPortraits();
      loadIdentityImages();
    });
    if (state.soundtrackEnabled) requestCurrentStoryTrack();
  }
  function trackArtwork(track) {
    if (track?.artwork) return track.artwork;
    const uri = track?.uri || "";
    const match = uri.match(/[?&]v=([^&]+)/) || uri.match(/youtu\.be\/([^?]+)/);
    return match ? `https://i.ytimg.com/vi/${encodeURIComponent(match[1])}/hqdefault.jpg` : "";
  }
  function goToStory(index, smooth = true) {
    const target = Math.max(0, Math.min(state.stories.length - 1, index));
    const card = el("story-track").children[target];
    if (card) card.scrollIntoView({ behavior: smooth ? "smooth" : "instant", block: "nearest", inline: "center" });
    setCurrentStory(target);
  }
  function setCurrentStory(index) {
    if (!state.stories.length) return;
    const target = Math.max(0, Math.min(state.stories.length - 1, index));
    const changed = target !== state.currentStory;
    const update = () => {
      state.currentStory = target;
      [...el("story-track").children].forEach((card,i) => card.classList.toggle("active", i === target));
      [...el("story-progress").children].forEach((segment,i) => {
        segment.classList.toggle("done", i < target);
        segment.firstElementChild.style.width = i === target ? "100%" : "";
      });
      el("story-current").textContent = String(target+1).padStart(2,"0");
      if (changed) animateCurrentStory();
    };
    if (changed && state.viewerOpen && document.startViewTransition) {
      try { document.startViewTransition(update).finished.catch(() => {}); }
      catch { update(); }
    } else update();
    // Keep media playback in the navigation event's call stack. Running it
    // inside the View Transition update callback can lose the user's gesture
    // activation and cause YouTube autoplay to be blocked.
    if (changed && state.soundtrackEnabled) {
      state.currentStory = target;
      requestCurrentStoryTrack();
    }
  }
  function animateCurrentStory() {
    const active = el("story-track").children[state.currentStory];
    if (!active) return;
    active.querySelectorAll(".anim-in").forEach(node => {
      node.style.animation = "none";
      void node.offsetHeight;
      node.style.animation = "";
    });
  }
  function fitStoryCardText(card) {
    for (const title of card.querySelectorAll(".story-title")) {
      let size = parseFloat(getComputedStyle(title).fontSize) || 32;
      const minimum = title.classList.contains("long-title") ? 16 : 18;
      for (let attempt = 0; attempt < 16 && title.clientHeight > 0 && title.scrollHeight > title.clientHeight + 2 && size > minimum; attempt++) {
        size = Math.max(minimum, size * 0.94);
        title.style.setProperty("font-size", `${size}px`, "important");
      }
    }
  }
  function nearestStoryIndex() {
    const viewport = el("story-viewport"), center = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
    let nearest = 0, distance = Infinity;
    [...el("story-track").children].forEach((card,index) => {
      const rect = card.getBoundingClientRect(), delta = Math.abs(rect.left + rect.width / 2 - center);
      if (delta < distance) { nearest = index; distance = delta; }
    });
    return nearest;
  }
  function loadStoryPortraits() {
    for (const img of el("story-track").querySelectorAll("img.artist-portrait")) {
      img.onerror = () => { img.style.display = "none"; };
      if (img.getAttribute("src")) img.onload = () => { img.parentElement.querySelector(".artist-portrait-fallback")?.remove(); };
      else lookupArtistPortrait(img.dataset.artistName, img.dataset.fallbackUrl, img);
    }
  }
  function loadIdentityImages() {
    for (const image of el("story-track").querySelectorAll("img.identity-avatar"))
      image.onerror = () => { image.style.display = "none"; };
  }
  async function lookupArtistPortrait(name, fallbackUrl, image) {
    try {
      const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("No portrait found");
      const data = await response.json();
      if (!data.thumbnail?.source) throw new Error("No portrait found");
      image.onload = () => { image.parentElement.querySelector(".artist-portrait-fallback")?.remove(); };
      let usedFallback = false;
      image.onerror = () => {
        if (fallbackUrl && !usedFallback) { usedFallback = true; image.src = fallbackUrl; }
        else image.style.display = "none";
      };
      image.src = data.thumbnail.source;
    } catch {
      if (fallbackUrl) { image.src = fallbackUrl; image.onload = () => image.parentElement.querySelector(".artist-portrait-fallback")?.remove(); }
    }
  }
  function parseYouTubeId(uri) {
    try {
      const url = new URL(uri);
      if (url.hostname.endsWith("youtu.be")) return url.pathname.split("/").filter(Boolean)[0] || "";
      if (url.hostname.includes("youtube.com")) return url.searchParams.get("v") || url.pathname.match(/\/(?:embed|shorts|live)\/([^/]+)/)?.[1] || "";
    } catch { /* Not a URL */ }
    return "";
  }
  let youtubeApiPromise;
  function ensureYouTubeApi() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (youtubeApiPromise) return youtubeApiPromise;
    youtubeApiPromise = new Promise((resolve, reject) => {
      const previousReady = window.onYouTubeIframeAPIReady;
      const ready = () => {
        try { previousReady?.(); } catch { /* Preserve any host-page callback. */ }
        if (window.YT?.Player) resolve(window.YT);
        else reject(new Error("YouTube player API did not initialize"));
      };
      window.onYouTubeIframeAPIReady = ready;
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onload = () => { if (window.YT?.Player) resolve(window.YT); };
      script.onerror = () => { youtubeApiPromise = null; reject(new Error("Could not load YouTube player API")); };
      document.head.append(script);
    });
    return youtubeApiPromise;
  }
  function applyYouTubeVolume(player = state.youtubePlayer) {
    if (!player) return;
    player.setVolume(state.soundtrackMuted ? 0 : 100);
    if (state.soundtrackMuted) player.mute(); else player.unMute();
  }
  function destroyYouTubePlayer() {
    try { state.youtubePlayer?.destroy(); } catch { /* The iframe may already be unloading. */ }
    state.youtubePlayer = null;
    state.youtubePlayerReady = false;
    state.youtubePlayerLoading = false;
    state.youtubeRequest = null;
  }
  function requestYouTubeTrack(videoId, startSeconds, uri) {
    state.youtubeRequest = { videoId, startSeconds, uri };
    if (state.youtubePlayerReady && state.youtubePlayer) {
      const request = state.youtubeRequest;
      state.youtubePlayer.loadVideoById({ videoId: request.videoId, startSeconds: request.startSeconds });
      applyYouTubeVolume();
      return;
    }
    if (state.youtubePlayerLoading) return;

    // Insert the autoplay iframe synchronously while the launch/slide control's
    // user activation is still live. Waiting for the IFrame API first means
    // creating it after a network round trip, which browsers commonly block.
    state.youtubePlayerLoading = true;
    const initial = state.youtubeRequest;
    const iframe = document.createElement("iframe");
    iframe.id = "afterglow-youtube-player";
    iframe.width = "200"; iframe.height = "200";
    iframe.title = "Story soundtrack";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(initial.videoId)}?autoplay=1&controls=0&playsinline=1&rel=0&start=${initial.startSeconds}&mute=${state.soundtrackMuted ? 1 : 0}&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
    const playerElement = el("sound-player");
    playerElement.innerHTML = "";
    playerElement.append(iframe);
    ensureYouTubeApi().then(api => {
      if (!state.soundtrackEnabled || !state.youtubeRequest || !iframe.isConnected) {
        state.youtubePlayerLoading = false;
        return;
      }
      state.youtubePlayer = new api.Player(iframe, {
        events: {
          onReady: event => {
            state.youtubePlayer = event.target;
            state.youtubePlayerReady = true;
            state.youtubePlayerLoading = false;
            applyYouTubeVolume(event.target);
            const latest = state.youtubeRequest;
            if (!state.soundtrackEnabled || !latest) { destroyYouTubePlayer(); return; }
            if (latest.videoId !== initial.videoId || latest.startSeconds !== initial.startSeconds)
              event.target.loadVideoById({ videoId: latest.videoId, startSeconds: latest.startSeconds });
          },
          onAutoplayBlocked: () => {
            const currentRequest = state.youtubeRequest;
            if (currentRequest && state.stories[state.currentStory]?.trackUri === currentRequest.uri)
              state.lastSoundtrackUri = "";
            el("sound-status").textContent = "Your browser blocked autoplay; changing slides will retry the soundtrack";
          },
          onStateChange: event => {
            if (event.data === api.PlayerState.PLAYING)
              el("sound-status").textContent = "Now playing this slide's track";
          },
          onError: event => {
            el("sound-status").textContent = `YouTube preview unavailable for this track (${event.data})`;
          }
        }
      });
    }).catch(error => {
      state.youtubePlayerLoading = false;
      state.youtubePlayerReady = false;
      state.youtubePlayer = null;
      if (state.stories[state.currentStory]?.trackUri === uri) state.lastSoundtrackUri = "";
      el("sound-status").textContent = `${error.message}; open the track directly if needed`;
    });
  }
  function stopStoryTrack() {
    clearTimeout(state.soundtrackStartTimer);
    state.soundtrackStartTimer = null;
    destroyYouTubePlayer();
    el("sound-player").innerHTML = "";
    el("sound-dock").hidden = true;
    el("sound-dock").classList.remove("sound-youtube");
    state.lastSoundtrackUri = "";
    state.soundcloudWidget = null;
  }
  function requestCurrentStoryTrack() {
    clearTimeout(state.soundtrackStartTimer);
    state.soundtrackStartTimer = null;
    const story = state.stories[state.currentStory];
    const delayedReveal = story && (story.kind === "repeat-track-hero" || story.kind === "repeat-artist-hero"
      || (story.rank === 1 && (story.kind === "song-reveal" || story.kind === "artist")));
    if (!delayedReveal) {
      playCurrentStoryTrack();
      return;
    }
    // Let the special reveal land before switching to its soundtrack. Keep the
    // prior track paused in the meantime, including when both slides use the
    // same URI, then force the target track to start after the art/title reveal.
    try { state.youtubePlayer?.pauseVideo(); } catch { /* Player may be between slides. */ }
    try { state.soundcloudWidget?.pause(); } catch { /* SoundCloud may not be ready. */ }
    el("sound-player").querySelector("audio")?.pause();
    state.lastSoundtrackUri = "";
    const target = state.currentStory;
    state.soundtrackStartTimer = setTimeout(() => {
      state.soundtrackStartTimer = null;
      if (state.soundtrackEnabled && state.currentStory === target) playCurrentStoryTrack(true);
    }, 4700);
  }
  let soundcloudApiPromise;
  function ensureSoundcloudApi() {
    if (window.SC?.Widget) return Promise.resolve(window.SC);
    if (soundcloudApiPromise) return soundcloudApiPromise;
    soundcloudApiPromise = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = "https://w.soundcloud.com/player/api.js";
      script.onload = () => window.SC?.Widget ? resolve(window.SC) : reject(new Error("SoundCloud player API unavailable"));
      script.onerror = reject;
      document.head.append(script);
    });
    return soundcloudApiPromise;
  }
  function playCurrentStoryTrack(force = false) {
    if (!state.soundtrackEnabled) return;
    const uri = state.stories[state.currentStory]?.trackUri || "";
    const story = state.stories[state.currentStory];
    if (!uri) {
      destroyYouTubePlayer();
      el("sound-player").innerHTML = "";
      el("sound-dock").classList.remove("sound-youtube");
      el("sound-status").textContent = "No track is linked to this slide";
      el("sound-dock").hidden = false;
      state.lastSoundtrackUri = "";
      return;
    }
    if (!force && uri === state.lastSoundtrackUri) return;
    state.lastSoundtrackUri = uri;
    state.soundcloudWidget = null;
    const player = el("sound-player");
    el("sound-dock").hidden = false;
    const youtubeId = parseYouTubeId(uri);
    if (youtubeId) {
      el("sound-dock").classList.add("sound-youtube");
      const durationSeconds = (story?.durationMs || 0) / 1000;
      const startSeconds = durationSeconds > 40
        ? Math.floor(Math.min(durationSeconds - 15, durationSeconds * (0.20 + Math.random() * 0.05)))
        : 10;
      el("sound-status").textContent = `YouTube preview · starts near ${startSeconds}s`;
      player.className = "sound-player";
      requestYouTubeTrack(youtubeId, startSeconds, uri);
      return;
    }
    destroyYouTubePlayer();
    player.innerHTML = "";
    el("sound-dock").classList.remove("sound-youtube");
    const soundcloud = /soundcloud\.com\//i.test(uri);
    if (soundcloud) {
      el("sound-status").textContent = "SoundCloud preview · choosing a later moment…";
      const iframe = document.createElement("iframe"); iframe.title = "Story soundtrack"; iframe.allow = "autoplay";
      iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(uri)}&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`;
      player.append(iframe); player.className = "sound-player";
      ensureSoundcloudApi().then(api => {
        const widget = api.Widget(iframe);
        state.soundcloudWidget = widget;
        widget.bind(api.Widget.Events.READY, () => widget.getDuration(duration => {
          const start = duration > 40000 ? Math.floor(duration * (0.20 + Math.random() * 0.05)) : 0;
          widget.seekTo(start);
          widget.setVolume(state.soundtrackMuted ? 0 : 100);
          widget.play();
          el("sound-status").textContent = start ? `SoundCloud preview · starts near ${Math.floor(start/1000)}s` : "SoundCloud soundtrack";
        }));
      }).catch(() => { el("sound-status").textContent = "Press play in the SoundCloud player"; });
      return;
    }
    if (/\.(mp3|m4a|ogg|opus|wav|aac)(?:$|[?#])/i.test(uri)) {
      el("sound-status").textContent = "Now playing this story's track";
      const audio = document.createElement("audio"); audio.autoplay = true; audio.muted = state.soundtrackMuted; audio.src = uri;
      audio.addEventListener("loadedmetadata", () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (duration > 40) audio.currentTime = Math.floor(Math.min(duration - 15, duration * (0.20 + Math.random() * 0.05)));
        audio.play().catch(() => { el("sound-status").textContent = "Press play in the audio control"; });
      }, { once: true });
      player.append(audio); player.className = "sound-player"; return;
    }
    const spotify = uri.match(/open\.spotify\.com\/(?:intl-[^/]+\/)?track\/([A-Za-z0-9]+)/);
    if (spotify) {
      el("sound-status").textContent = "Spotify preview · press play in the player";
      const iframe = document.createElement("iframe"); iframe.title = "Story soundtrack"; iframe.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
      iframe.src = `https://open.spotify.com/embed/track/${spotify[1]}?utm_source=generator&theme=0`;
      player.append(iframe); player.className = "sound-player"; return;
    }
    el("sound-status").textContent = "This source opens in its music player";
    const link = document.createElement("a"); link.className = "sound-link"; link.href = uri; link.target = "_blank"; link.rel = "noopener"; link.textContent = "Open this track ↗"; player.append(link);
  }
  function setSoundtrackMuted(muted) {
    state.soundtrackMuted = muted;
    for (const button of document.querySelectorAll("[data-toggle-mute]")) {
      button.innerHTML = audioIcon(muted);
      button.setAttribute("aria-label", muted ? "Unmute soundtrack" : "Mute soundtrack");
      button.title = muted ? "Unmute soundtrack" : "Mute soundtrack";
    }
    el("sound-player").querySelectorAll("audio").forEach(audio => { audio.muted = muted; });
    if (state.youtubePlayerReady) applyYouTubeVolume();
    state.soundcloudWidget?.setVolume(muted ? 0 : 100);
    const youtube = el("sound-player").querySelector('iframe[src*="youtube"]');
    if (youtube?.contentWindow) {
      youtube.contentWindow.postMessage(JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }), "*");
    }
  }
  function renderIntro(stats) {
    const earliest = stats.rows.filter(row => row.date).sort((a,b) => a.date - b.date)[0];
    el("intro-track-content").innerHTML = earliest
      ? `<div><h2>${escapeHtml(earliest.title)}</h2><div>${escapeHtml(earliest.artist)}</div></div><p>FIRST PLAY<br>${escapeHtml(fmtDate(earliest.date).toUpperCase())}</p>`
      : `<div><h2>Your opening track is still a mystery.</h2><div>This archive has no usable timestamps.</div></div><p>FIRST PLAY<br>—</p>`;
  }
  function renderDay(stats) {
    const total = [...stats.dayParts.values()].reduce((sum, value) => sum + value, 0) || 1;
    el("day-chart").innerHTML = [...stats.dayParts.entries()].map(([name, value]) => `<div class="day-row"><span>${name}</span><div class="day-bar"><span style="width:${(value / total * 100).toFixed(1)}%"></span></div><span class="day-value">${Math.round(value / total * 100)}%</span></div>`).join("");
  }
  function renderSongs(stats) {
    const top = stats.songs[0];
    if (!top) return;
    const peak = peakSongDay(top);
    el("number-one").innerHTML = `<div><div class="card-kicker">THE MOST RETURNED TO <span>·</span> #01</div><h2>${escapeHtml(top.title)}</h2><div class="song-artist">${escapeHtml(top.artist)}</div></div><div class="song-metrics"><span><b>${top.plays.toLocaleString()}</b>PLAYS</span><span><b>${fmtMinutes(top.minutes, 1)}</b>MINUTES</span><span><b>${escapeHtml(fmtDate(top.first))}</b>FIRST PLAY</span><span><b>${escapeHtml(peak ? fmtDate(peak.date) : "—")}</b>PEAK DAY${peak ? ` · ${peak.count} PLAYS` : ""}</span></div>`;
    el("song-list").innerHTML = stats.songs.slice(0, 5).map((song, index) => `<li class="rank-item"><span class="rank-num">${String(index + 1).padStart(2,"0")}</span><div><div class="rank-title">${escapeHtml(song.title)}</div><div class="rank-artist">${escapeHtml(song.artist)}</div></div><span class="rank-count">${song.plays} PLAYS</span></li>`).join("");
  }
  function artistTrack(artist) {
    if (!(artist?.tracks instanceof Map)) return null;
    return [...artist.tracks.values()].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes)[0] || null;
  }
  function artistPhotoUrl(artist) {
    if (artist.imageUrl) return artist.imageUrl;
    if (artist.artwork) return artist.artwork;
    const track = artistTrack(artist);
    if (track?.uri) {
      const match = track.uri.match(/[?&]v=([^&]+)/) || track.uri.match(/youtu\.be\/([^?]+)/);
      if (match) return `https://i.ytimg.com/vi/${encodeURIComponent(match[1])}/hqdefault.jpg`;
    }
    return "";
  }
  async function lookupArtistPhoto(artist, image) {
    if (!artist || image.dataset.lookupAttempted) return;
    image.dataset.lookupAttempted = "true";
    try {
      const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(artist)}`, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const data = await response.json();
      if (data.thumbnail?.source) {
        image.src = data.thumbnail.source;
        image.onload = () => { image.style.display = "block"; image.nextElementSibling.style.display = "none"; };
      }
    } catch { /* Portraits are optional; the illustrated initial remains as a local fallback. */ }
  }
  function renderArtists(stats) {
    el("artist-grid").innerHTML = stats.artists.slice(0, 5).map((artist,index) => {
      const track = artistTrack(artist);
      const peak = artist.peakMonth ? monthLabel(artist.peakMonth[0]) : "—";
      const photo = artistPhotoUrl(artist);
      return `<article class="artist-card"><div class="artist-photo"><span class="artist-rank">ARTIST NO. ${String(index + 1).padStart(2,"0")}</span><img alt="${escapeHtml(artist.name)}" ${photo ? `src="${escapeHtml(photo)}"` : ""}><span class="photo-fallback">${escapeHtml([...artist.name][0]?.toUpperCase() || "♪")}</span></div><div class="artist-details"><h3 title="${escapeHtml(artist.name)}">${escapeHtml(artist.name)}</h3><div class="artist-minutes">${fmtMinutes(artist.minutes,1)} MINUTES</div><p>TOP TRACK<br><strong>${escapeHtml(track?.title || "—")}</strong></p><div class="artist-meta">FIRST PLAY · ${escapeHtml(fmtDate(artist.first))}<br>PEAK MONTH · ${escapeHtml(peak)}<br>LONGEST STREAK · ${artist.streak} DAY${artist.streak === 1 ? "" : "S"}</div></div></article>`;
    }).join("");
    for (const artist of stats.artists.slice(0,5)) {
      const images = [...el("artist-grid").querySelectorAll("img")];
      const image = images[stats.artists.slice(0,5).indexOf(artist)];
      if (!image) continue;
      image.onerror = () => { image.style.display = "none"; image.nextElementSibling.style.display = "block"; };
      if (image.getAttribute("src")) image.onload = () => { image.style.display = "block"; image.nextElementSibling.style.display = "none"; };
      else lookupArtistPhoto(artist.name, image);
    }
  }
  function renderMonths(stats) {
    let months = [...stats.months.entries()].sort((a,b) => a[0].localeCompare(b[0]));
    if (state.period === "all") months = months.slice(-12);
    el("monthly-list").innerHTML = months.length ? months.map(([month,data]) => {
      const winner = topArtistForMonth(data);
      return `<div class="month-row"><span class="month-name">${escapeHtml(monthLabel(month).toUpperCase())}</span><span class="month-dot"></span><span class="month-artist">${escapeHtml(winner?.name || "—")}</span><span class="month-count">${winner ? `${winner.plays} plays` : ""}</span></div>`;
    }).join("") : `<p class="micro-note">Monthly artist rankings need dated plays in this archive.</p>`;
  }
  function shorten(value, max) { value = String(value ?? ""); return value.length > max ? value.slice(0,max-1)+"…" : value; }
  const exportAssetCache = new Map();
  async function imageAsDataUri(url) {
    if (!url) return "";
    if (exportAssetCache.has(url)) return exportAssetCache.get(url);
    const result = (async () => {
      try {
        const response = await fetch(url, { mode: "cors", credentials: "omit" });
        if (!response.ok) return "";
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) return "";
        return await new Promise(resolve => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        });
      } catch { return ""; }
    })();
    exportAssetCache.set(url, result);
    return result;
  }
  function xmlText(value) { return escapeHtml(value); }
  function svgText(x, y, value, size = 34, color = "#fff", weight = 700, anchor = "start", family = "Arial, sans-serif") {
    return `<text x="${x}" y="${y}" fill="${color}" font-family="${family}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${xmlText(value)}</text>`;
  }
  function wrapWords(value,maxChars) {
    const words = String(value || "").split(/\s+/), lines = [];
    let line = "";
    for (const word of words) {
      if (!line) line = word;
      else if ((line + " " + word).length <= maxChars) line += " " + word;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines;
  }
  function svgWrapped(x, y, value, maxChars, size = 42, color = "#fff", lineHeight = 1.15, weight = 700) {
    const lines = wrapWords(value,maxChars);
    return lines.map((text,index) => svgText(x, y + index * size * lineHeight, text, size, color, weight)).join("");
  }
  function storyIdentityText() {
    if (state.user) {
      const cached = state.userMetadata[state.user] || {};
      return state.userName || cached.servers?.[state.server]?.name || cached.name || commonValue(state.lastStats?.rows || [], "userName") || "Listener";
    }
    if (state.server) return state.serverName || state.serverMetadata[state.server]?.name || commonValue(state.lastStats?.rows || [], "guildName") || "Server";
    return "All servers";
  }
  function storyIdentityAvatarUrl(stats) {
    if (state.user) {
      const cached = state.userMetadata[state.user] || {};
      return state.userAvatar || cached.servers?.[state.server]?.avatarUrl || cached.avatarUrl || commonValue(stats.rows,"avatarUrl") || defaultDiscordAvatar(state.user);
    }
    if (state.server) return state.serverIcon || state.serverMetadata[state.server]?.iconUrl || commonValue(stats.rows,"guildIconUrl");
    return "";
  }
  function storyCardSvg(stats, index, logoDataUri, photoDataUri = "", avatarDataUri = "") {
    const story = state.stories[index], kind = story?.kind || "cover";
    const songs = stats.songs.slice(0, 5), artists = stats.artists.slice(0, 5);
    const basePalette = ({
      cover: ["#091735", "#16769c", "#eafaff"], minutes: ["#06132b", "#263c71", "#d9f7ff"],
      first: ["#bceefa", "#3b9dbb", "#07172e"], "top-song": ["#0b2855", "#167e9c", "#f0fbff"],
      "top-songs": ["#e9f7fb", "#a5d9e5", "#08152f"], "song-list": ["#e9f7fb", "#a5d9e5", "#08152f"],
      "song-intro": ["#0b2149", "#126e99", "#e8faff"], "song-reveal": ["#102c58", "#167e9c", "#f0fbff"],
      "artist-list": ["#def4f8", "#86c6d5", "#08152f"], "server-listeners": ["#0c2a47", "#245e91", "#f0fbff"],
      "repeat-intro": ["#163c6a", "#387ca0", "#f0fbff"],
      "repeat-track": ["#173c6d", "#277ea0", "#f0fbff"], "repeat-artist": ["#123c58", "#4aaac0", "#f2fbff"],
      "repeat-track-hero": ["#07152e", "#103e69", "#f1fbff"], "repeat-artist-hero": ["#09152e", "#123e59", "#f1fbff"],
      "artist-intro": ["#0d2854", "#2386a6", "#eafaff"],
      artist: ["#0a1c3b", "#1d6583", "#f0fbff"], months: ["#dff5fa", "#80b8d2", "#08152f"],
      day: ["#c9f0f6", "#49bad0", "#08152f"], genres: ["#12425f", "#2b7e9e", "#f0fbff"],
      final: ["#081832", "#177b9c", "#f0fbff"]
    })[kind] || ["#10254a", "#265b7d", "#f0fbff"];
    const rankedPalette = {
      "song-reveal": { 5:["#24476e","#286c88","#f3fbff"], 4:["#0b355b","#1d8399","#f3fbff"], 3:["#202c62","#236c92","#f3fbff"], 2:["#d7f3f5","#78c6d7","#071832"], 1:["#0c2855","#146e96","#f3fbff"] },
      artist: { 5:["#193b61","#0a1a37","#f3fbff"], 4:["#16486c","#09182e","#f3fbff"], 3:["#283d75","#081a39","#f3fbff"], 2:["#0e496a","#071630","#f3fbff"], 1:["#0a2147","#07152e","#f3fbff"] }
    };
    const [colorA,colorB,ink] = (rankedPalette[kind] && story.rank ? rankedPalette[kind][story.rank] : null) || basePalette;
    const bits = [];
    const period = periodText(state.period);
    const cardHeight = 1600;
    bits.push(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1600" viewBox="0 0 900 1600"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${colorA}"/><stop offset="1" stop-color="${colorB}"/></linearGradient><radialGradient id="glow"><stop stop-color="#ffffff" stop-opacity=".48"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs><rect width="900" height="1600" rx="54" fill="url(#bg)"/><circle cx="820" cy="230" r="390" fill="url(#glow)"/>`);
    if (photoDataUri && (kind === "repeat-track" || kind === "repeat-artist")) {
      bits.push('<image href="' + photoDataUri + '" x="0" y="0" width="900" height="1600" preserveAspectRatio="xMidYMid slice" opacity=".38"/>');
      bits.push('<rect width="900" height="1600" fill="url(#bg)" opacity=".72"/>');
    }
    bits.push(`<circle cx="70" cy="85" r="34" fill="#07152d"/>${logoDataUri ? `<image href="${logoDataUri}" x="55" y="58" width="30" height="54" preserveAspectRatio="xMidYMid meet"/>` : ""}`);
    bits.push(svgText(128,84,"afterglow",29,ink,700));
    bits.push(svgText(130,111,"by Renz-bot",15,ink,600));
    bits.push(svgText(825,86,`${String(index+1).padStart(2,"0")} / ${String(state.stories.length).padStart(2,"0")}`,17,ink,700,"end","Arial, sans-serif"));
    bits.push(svgText(70,173,period.toUpperCase(),16,ink,700));
    const addRule = (y, color = ink) => bits.push(`<path d="M70 ${y} H830" stroke="${color}" stroke-opacity=".35" stroke-width="2"/>`);
    const listRows = (rows, y, type, compact = false) => {
      let cursor = y;
      rows.forEach((item,i) => {
        const yy = compact ? cursor : y + i * 100;
        bits.push(svgText(75,yy,String(i+1).padStart(2,"0"),compact ? 15 : 22,(kind === "top-songs" || kind === "song-list" || kind === "artist-list") ? "#167e9c" : "#65d9eb",700));
        let rowHeight = compact ? 59 : 100;
        if (type === "artists") {
          const lines = compact ? wrapWords(item.name,45) : null;
          bits.push(svgWrapped(145,yy,item.name,compact ? 45 : 28,compact ? 14 : 28,ink,1.05,700));
          bits.push(svgText(815,yy,`${fmtMinutes(item.minutes)} MIN`,compact ? 13 : 17,ink,700,"end","Arial, sans-serif"));
          if (compact) rowHeight = Math.max(rowHeight, lines.length * 15 + 8);
        } else {
          const titleLines = compact ? wrapWords(item.title,96) : null;
          bits.push(svgWrapped(145,yy,item.title,compact ? 96 : 35,compact ? 11 : 25,ink,1.05,700));
          const artistY = compact ? yy + titleLines.length * 12 + 2 : yy + 34;
          bits.push(svgText(145,artistY,shorten(item.artist,compact ? 80 : 42),compact ? 9 : 16,ink,500));
          bits.push(svgText(815,yy,`${item.plays} PLAYS`,compact ? 12 : 16,ink,700,"end","Arial, sans-serif"));
          if (compact) rowHeight = Math.max(rowHeight, titleLines.length * 12 + 23);
        }
        addRule(yy + rowHeight - 5, ink);
        if (compact) cursor += rowHeight;
      });
    };

    if (kind === "cover") {
      bits.push(svgText(70,425,shorten(state.period.startsWith("year:") ? state.period.slice(5) : period,12),142,"#6fe1ee",900));
      bits.push(svgWrapped(70,590,"Your sound, in full color.",18,66,"#eafaff",1.02,900));
      bits.push(svgText(75,920,fmtListenTime(stats.totalMinutes),57,"#eafaff",900));
      bits.push(svgText(75,970,"MINUTES LISTENED",17,"#c4edf8",700));
      bits.push(svgText(75,1085,`${stats.uniqueTracks.toLocaleString()} TRACKS`,27,"#eafaff",700));
      bits.push(svgText(75,1140,`${stats.uniqueArtists.toLocaleString()} ARTISTS`,27,"#eafaff",700));
    } else if (kind === "minutes") {
      bits.push(svgWrapped(70,400,"Time in music",20,59,"#fff",1.05,900));
      bits.push(svgText(70,700,fmtListenTime(stats.totalMinutes),93,"#d3c4ff",900));
      bits.push(svgWrapped(75,805,`${fmtMinutes(stats.totalMinutes)} known minutes across ${stats.rows.length.toLocaleString()} plays.`,34,28,"#fff",1.2));
      bits.push(svgWrapped(75,1060,`${stats.durationKnown.toLocaleString()} plays include recorded duration.`,35,21,"#ddd",1.2,500));
    } else if (kind === "first" || kind === "top-song") {
      const item = kind === "first" ? [...songs].sort((a,b) => (a.first || Infinity) - (b.first || Infinity))[0] : songs[0];
      if (photoDataUri) bits.push(`<image href="${photoDataUri}" x="500" y="250" width="330" height="330" preserveAspectRatio="xMidYMid slice" clip-path="circle(165px at 665px 415px)"/>`);
      bits.push(svgText(70,390,kind === "first" ? "THE FIRST TRACK" : "YOUR MOST PLAYED",17,ink,700));
      bits.push(svgWrapped(70,560,item?.title || "No track found",24,56,ink,1.05,900));
      bits.push(svgWrapped(70,700,item?.artist || "",28,27,ink,1.1,600));
      bits.push(svgText(70,900,`${item?.plays || 0} PLAYS`,28,ink,700));
      bits.push(svgText(70,960,`${fmtMinutes(item?.minutes || 0)} MINUTES`,26,ink,700));
      bits.push(svgWrapped(70,1090,`First played ${item?.first ? fmtDate(item.first) : "—"}`,30,21,ink,600));
      if (kind === "top-song") {
        const peak = item ? peakSongDay(item) : null;
        bits.push(svgWrapped(70,1175,`Peak day ${peak ? fmtDate(peak.date) : "—"}`,32,21,ink,600));
      }
    } else if (kind === "song-intro") {
      bits.push(svgWrapped(70,385,"Five tracks. One soundtrack.",20,64,ink,1.04,900));
      bits.push(svgText(75,650,`COUNTING DOWN FROM NO. ${Math.min(5,stats.songs.length).toString().padStart(2,"0")}`,19,ink,700));
    } else if (kind === "song-reveal") {
      const rank = story.rank || 1, item = stats.songs[rank - 1];
      if (photoDataUri) bits.push(`<image href="${photoDataUri}" x="500" y="230" width="330" height="330" preserveAspectRatio="xMidYMid slice" clip-path="circle(165px at 665px 395px)"/>`);
      bits.push(svgText(70,350,`NO. ${String(rank).padStart(2,"0")}`,90,"#83eafa",900));
      bits.push(svgWrapped(70,700,item?.title || "Track",23,50,ink,1.05,900));
      bits.push(svgWrapped(75,820,item?.artist || "",30,25,ink,1.1,600));
      bits.push(svgText(75,960,`${item?.plays || 0} PLAYS`,28,ink,800));
      bits.push(svgText(75,1015,`${fmtMinutes(item?.minutes || 0)} MINUTES`,22,ink,700));
      bits.push(svgWrapped(75,1120,`First played ${item?.first ? fmtDate(item.first) : "—"}`,34,20,ink,600));
      const peak = item ? peakSongDay(item) : null;
      bits.push(svgWrapped(75,1205,`Peak day ${peak ? fmtDate(peak.date) : "—"}`,34,20,ink,600));
    } else if (kind === "song-list" || kind === "top-songs") {
      bits.push(svgWrapped(70,365,"Top songs, one to fifteen.",22,55,ink,1.05,900));
      bits.push(svgText(75,485,"RANKED BY PLAY COUNT",16,ink,700));
      listRows(stats.songs.slice(0,15),535,"songs",true);
    } else if (kind === "artist-list") {
      bits.push(svgWrapped(70,365,"Top artists, one to fifteen.",22,55,ink,1.05,900));
      bits.push(svgText(75,485,"RANKED BY MINUTES",16,ink,700));
      listRows(stats.artists.slice(0,15),535,"artists",true);
    } else if (kind === "server-listeners") {
      bits.push(svgWrapped(70,365,"Top listeners in this server.",24,53,ink,1.05,900));
      summarizeUsers(stats.rows).slice(0,5).forEach((user,i) => {
        const yy = 570 + i * 145;
        bits.push(svgText(75,yy,String(i+1).padStart(2,"0"),21,"#83eafa",700));
        bits.push(svgWrapped(145,yy,displayTitle(user.name,30),28,27,ink,1.08,700));
        bits.push(svgText(145,yy+39,`${user.plays} PLAYS  ·  ${user.uniqueTracks} TRACKS`,15,ink,500));
        bits.push(svgText(815,yy,`${fmtMinutes(user.minutes)} MIN`,17,ink,700,"end"));
        addRule(yy+71,ink);
      });
    } else if (kind === "repeat-intro") {
      bits.push(svgWrapped(70,420,"The tracks and artists you returned to most.",23,53,ink,1.05,900));
      bits.push(svgText(75,700,"YOUR TOP THREE LOOPS",18,ink,700));
    } else if (kind === "repeat-track-hero" || kind === "repeat-artist-hero") {
      const isArtist = kind === "repeat-artist-hero";
      const item = isArtist
        ? [...stats.artists].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes)[0]
        : [...stats.songs].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes)[0];
      const title = isArtist ? item?.name || "Artist" : item?.title || "Track";
      bits.push(svgWrapped(70,300,isArtist ? "Among the artists you listen to, one keeps finding its way back." : "Of all the songs you played, one kept calling you back.",30,34,"#d9f8ff",1.15,600));
      if (photoDataUri) bits.push(`<image href="${photoDataUri}" x="300" y="490" width="300" height="300" preserveAspectRatio="xMidYMid slice" clip-path="circle(150px at 450px 640px)"/>`);
      else bits.push(`<circle cx="450" cy="640" r="150" fill="#ffffff14" stroke="#9beefa" stroke-opacity=".6" stroke-width="3"/>`);
      bits.push(svgText(450,870,isArtist ? "YOUR MOST REPLAYED ARTIST" : "YOUR MOST REPLAYED TRACK",16,"#9beefa",700,"middle","Arial, sans-serif"));
      bits.push(svgWrapped(100,950,title,36,47,"#f1fbff",1.05,900));
      if (!isArtist) bits.push(svgWrapped(100,1040,item?.artist || "",45,24,"#9beefa",1.1,600));
      const metricY = isArtist ? 1070 : 1110;
      bits.push(svgText(260,metricY,`${item?.plays || 0}`,58,"#a1f2fb",900,"middle"));
      bits.push(svgText(260,metricY+31,"TIMES RETURNED",13,"#d5f6fb",700,"middle","Arial, sans-serif"));
      bits.push(svgText(635,metricY,`${fmtMinutes(item?.minutes || 0,1)}`,39,"#d5f6fb",700,"middle"));
      bits.push(svgText(635,metricY+31,"MINUTES LISTENED",13,"#d5f6fb",700,"middle","Arial, sans-serif"));
      if (isArtist) {
        const songs = [...(item?.tracks?.values?.() || [])].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes).slice(0,3);
        songs.forEach((song,i) => {
          const yy = 1230 + i*58;
          bits.push(svgText(100,yy,String(i+1).padStart(2,"0"),20,"#8cecf6",700));
          bits.push(svgText(155,yy,shorten(song.title,52),17,"#f1fbff",600));
          bits.push(svgText(800,yy,`${song.plays}×`,16,"#b8d9e1",600,"end"));
          addRule(yy+18,"#c1f4ff");
        });
      }
    } else if (kind === "repeat-track" || kind === "repeat-artist") {
      const rank = Number(story.title.match(/(\d+)$/)?.[1] || 1);
      const item = kind === "repeat-track"
        ? [...stats.songs].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes)[rank-1]
        : [...stats.artists].sort((a,b) => b.plays - a.plays || b.minutes - a.minutes)[rank-1];
      bits.push(svgText(70,390,`${kind === "repeat-track" ? "SONG" : "ARTIST"} LOOP NO. ${rank}`,17,ink,700));
      bits.push(svgWrapped(70,610,kind === "repeat-track" ? item?.title || "Track" : item?.name || "Artist",24,55,ink,1.05,900));
      if (kind === "repeat-track") bits.push(svgWrapped(75,735,item?.artist || "",30,24,ink,1.1,600));
      bits.push(svgText(75,930,`${item?.plays || 0} PLAYS`,43,ink,900));
      bits.push(svgText(75,1000,`${fmtMinutes(item?.minutes || 0)} MINUTES LISTENED`,19,ink,700));
    } else if (kind === "artist-intro") {
      bits.push(svgText(70,490,`${stats.uniqueArtists.toLocaleString()} ARTISTS`,28,ink,700));
      bits.push(svgWrapped(70,665,"Here are your top five.",18,64,ink,1.05,900));
      bits.push(svgText(70,1110,"REVEALING FROM NO. 05 TO NO. 01",18,ink,700));
    } else if (kind === "artist") {
      const rank = story.rank || 1;
      const item = stats.artists[rank - 1];
      if (photoDataUri) bits.push(`<image href="${photoDataUri}" x="0" y="0" width="900" height="990" preserveAspectRatio="xMidYMid slice" opacity=".82"/>`);
      bits.push(`<rect x="0" y="730" width="900" height="390" fill="url(#bg)" opacity=".8"/>`);
      bits.push(svgText(70,345,`NO. ${String(rank).padStart(2,"0")}`,95,"#83eafa",900));
      bits.push(svgWrapped(70,860,item?.name || "Artist",24,63,"#fff",1.03,900));
      bits.push(svgText(75,965,`${fmtMinutes(item?.minutes || 0)} MINUTES WITH THEM`,19,"#83eafa",700));
      bits.push(svgWrapped(75,1050,`Top track: ${artistTrack(item || {tracks:new Map()})?.title || "—"}`,32,23,"#fff",1.1,600));
      bits.push(svgWrapped(75,1140,`First play ${fmtDate(item?.first)} · Peak month ${item?.peakMonth ? monthLabel(item.peakMonth[0]) : "—"} · ${item?.streak || 0}-day streak`,55,17,"#eee",1.2,500));
    } else if (kind === "months") {
      bits.push(svgWrapped(70,350,"Your no. 1 artist, month by month.",24,53,ink,1.03,900));
      const months = [...stats.months.entries()].sort((a,b) => a[0].localeCompare(b[0])).slice(state.period === "all" ? -12 : 0);
      months.forEach(([month,data],i) => {
        const winner = topArtistForMonth(data), yy = 510 + i * 72;
        bits.push(svgText(75,yy,monthLabel(month).toUpperCase(),17,ink,700));
        bits.push(svgText(300,yy,shorten(winner?.name || "—",36),24,ink,700));
        addRule(yy+21,ink);
      });
    } else if (kind === "day") {
      bits.push(svgWrapped(70,390,"A day in your sound.",24,60,ink,1.05,900));
      const total = [...stats.dayParts.values()].reduce((sum,value) => sum + value,0) || 1;
      [...stats.dayParts.entries()].forEach(([name,value],i) => {
        const yy = 650+i*155, width = 570*value/total;
        bits.push(svgText(75,yy,name,25,ink,700));
        bits.push(`<rect x="75" y="${yy+26}" width="570" height="28" rx="14" fill="#17191630"/><rect x="75" y="${yy+26}" width="${Math.max(2,width)}" height="28" rx="14" fill="#171916"/>`);
        bits.push(svgText(815,yy+50,`${Math.round(value/total*100)}%`,25,ink,700,"end"));
      });
    } else if (kind === "genres") {
      bits.push(svgWrapped(70,350,"More than one sound.",24,58,ink,1.04,900));
      bits.push(svgText(75,485,"TRACK-MATCHED GENRES · FULL MINUTES PER TAG",14,ink,700));
      const genres = stats.genres.slice(0,7);
      genres.forEach((genre,i) => {
        const yy = 570 + i * 91;
        bits.push(svgText(75,yy,String(i+1).padStart(2,"0"),19,"#83eafa",800));
        bits.push(svgText(145,yy,shorten(genre.name,35),25,ink,700));
        bits.push(svgText(815,yy,`${fmtMinutes(genre.minutes)} MIN`,17,ink,700,"end","Arial, sans-serif"));
        bits.push(svgText(145,yy+28,`${genre.plays} TAGGED PLAYS · ${genre.uniqueTracks} TRACKS`,13,ink,500));
        addRule(yy+50,ink);
      });
      const coverage = stats.totalMinutes > 0
        ? `${Math.round(stats.genreCoverageMinutes / stats.totalMinutes * 100)}% of known listening minutes matched to track genres`
        : `${Math.round(stats.genreCoveragePlays / Math.max(1,stats.rows.length) * 100)}% of plays matched to track genres`;
      bits.push(svgWrapped(75,1270,"A track can have several genres; its full minutes count toward each one, so totals overlap.",48,16,ink,1.18,600));
      bits.push(svgWrapped(75,1370,coverage,54,15,ink,1.15,600));
    } else if (kind === "final") {
      bits.push(svgWrapped(65,290,"Your sound, all together.",22,57,ink,1.03,900));
      bits.push(svgText(70,475,fmtListenTime(stats.totalMinutes),54,ink,900));
      bits.push(svgText(75,515,"TOTAL MINUTES LISTENED",15,ink,700));
      bits.push(svgText(75,580,`${stats.uniqueTracks} TRACKS  ·  ${stats.uniqueArtists} ARTISTS`,18,ink,700));
      bits.push(svgText(75,650,"TOP FIVE ARTISTS",17,"#d84c3d",800));
      artists.forEach((artist,i) => {
        const yy=700+i*64;
        bits.push(svgText(75,yy,String(i+1).padStart(2,"0"),17,"#d84c3d",700));
        bits.push(svgWrapped(135,yy,artist.name,43,17,ink,1.08,700));
        bits.push(svgText(815,yy,`${fmtMinutes(artist.minutes)} MIN`,14,ink,700,"end","monospace"));
      });
      bits.push(svgText(75,1030,"TOP FIVE TRACKS",17,"#d84c3d",800));
      let trackY=1080;
      songs.forEach((song,i) => {
        const yy=trackY, titleLines=wrapWords(song.title,78);
        bits.push(svgText(75,yy,String(i+1).padStart(2,"0"),14,"#d84c3d",700));
        titleLines.forEach((line,lineIndex) => bits.push(svgText(120,yy+lineIndex*15,line,13,ink,700)));
        const artistY=yy+titleLines.length*15+2;
        bits.push(svgText(120,artistY,song.artist,11,ink,500));
        bits.push(svgText(815,yy,`${song.plays}×`,14,ink,700,"end","monospace"));
        trackY=artistY+22;
      });
    }
    const identity = storyIdentityText();
    bits.push(`<circle cx="807" cy="1527" r="16" fill="#ffffff30"/>`);
    if (avatarDataUri) bits.push(`<image href="${avatarDataUri}" x="791" y="1511" width="32" height="32" preserveAspectRatio="xMidYMid slice" clip-path="circle(16px at 807px 1527px)"/>`);
    else bits.push(svgText(807,1533,[...identity][0]?.toUpperCase() || "♪",14,"#fff",700,"middle"));
    bits.push(svgText(778,1533,shorten(identity,18),15,"#fff",600,"end"));
    bits.push(`</svg>`);
    return bits.join("");
  }
  async function storyPhotoData(index) {
    const card = el("story-track").children[index];
    const image = card?.querySelector("img.artist-portrait, img.track-cover, img.repeat-artwork");
    if (!image) return "";
    const currentUrl = image.currentSrc || image.src || image.dataset.fallbackUrl || "";
    const embedded = await imageAsDataUri(currentUrl);
    return embedded || await imageAsDataUri(image.dataset.fallbackUrl || "");
  }
  function svgToPng(svg, cardWidth, cardHeight) {
    return new Promise((resolve,reject) => {
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      const image = new Image();
      image.onload = () => {
        // Keep the card's actual aspect ratio (including full-screen mobile cards)
        // and rasterize at a high enough resolution for crisp sharing/printing.
        const scale = Math.min(3, 2400 / Math.max(cardWidth, cardHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(cardWidth * scale));
        canvas.height = Math.max(1, Math.round(cardHeight * scale));
        const context = canvas.getContext("2d");
        context.drawImage(image,0,0,canvas.width,canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG export failed")),"image/png");
      };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not render card image")); };
      image.src = url;
    });
  }
  let genshinFontDataUri = null;
  async function getGenshinFontDataUri() {
    if (genshinFontDataUri !== null) return genshinFontDataUri;
    try {
      const response = await fetch(new URL("assets/genshin-impact-subset.ttf", window.location.href));
      if (!response.ok) throw new Error(`Font returned HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      genshinFontDataUri = `data:font/ttf;base64,${btoa(binary)}`;
    } catch { genshinFontDataUri = ""; }
    return genshinFontDataUri;
  }
  function copyComputedStyle(source, target) {
    const computed = getComputedStyle(source);
    for (let i = 0; i < computed.length; i++) {
      const property = computed[i];
      target.style.setProperty(property, computed.getPropertyValue(property));
    }
    target.style.setProperty("animation", "none", "important");
    target.style.setProperty("transition", "none", "important");
    if (source.matches?.(".anim-in")) {
      target.style.setProperty("opacity", "1", "important");
    }
    if (source.matches?.(".artist-reveal-ring")) {
      target.style.setProperty("opacity", ".18", "important");
      target.style.setProperty("transform", "scale(1.06) rotate(10deg)", "important");
    }
    if (source.matches?.(".song-reveal-disc")) {
      target.style.setProperty("opacity", "1", "important");
      target.style.setProperty("transform", "none", "important");
    }
    if (source.matches?.(".minutes-song-cover, .artist-minutes-portrait")) {
      target.style.setProperty("opacity", "1", "important");
      target.style.setProperty("transform", "none", "important");
      target.style.setProperty("filter", "none", "important");
    }
    if (source.matches?.(".repeat-tease, .repeat-hero-overline, .repeat-hero-feature, .repeat-hero-stats")) {
      target.style.setProperty("opacity", "1", "important");
      target.style.setProperty("transform", "none", "important");
    }
    if (source.matches?.(".repeat-tease-letter, .repeat-ellipsis i")) {
      target.style.setProperty("opacity", "1", "important");
      target.style.setProperty("animation", "none", "important");
    }
  }
  function copyPseudoElement(source, pseudo) {
    const computed = getComputedStyle(source, pseudo);
    if (!computed.content || computed.content === "none" || computed.content === "normal") return null;
    const element = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    for (let i = 0; i < computed.length; i++) {
      const property = computed[i];
      element.style.setProperty(property, computed.getPropertyValue(property));
    }
    element.style.setProperty("content", "none", "important");
    element.style.setProperty("animation", "none", "important");
    element.style.setProperty("transition", "none", "important");
    const text = computed.content;
    if (text.length >= 2 && text[0] === '"' && text[text.length - 1] === '"')
      element.textContent = text.slice(1, -1).replace(/\\A/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    return element;
  }
  async function cloneStoryForExport(source) {
    const clone = source.cloneNode(false);
    copyComputedStyle(source, clone);
    for (const child of source.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) clone.append(await cloneStoryForExport(child));
      else clone.append(child.cloneNode(true));
    }
    const before = copyPseudoElement(source, "::before");
    const after = copyPseudoElement(source, "::after");
    if (before) clone.prepend(before);
    if (after) clone.append(after);
    if (source instanceof HTMLImageElement) {
      const imageUrl = source.currentSrc || source.src;
      const embedded = await imageAsDataUri(imageUrl);
      if (embedded) clone.setAttribute("src", embedded);
      else clone.style.setProperty("visibility", "hidden", "important");
    }
    if (source.matches?.("[data-toggle-mute], [data-save-story], [data-download-all], [data-share-story], [data-replay-story], [data-view-profile], [data-exit-viewer]"))
      clone.style.setProperty("visibility", "hidden", "important");
    if (source instanceof HTMLButtonElement) clone.disabled = true;
    return clone;
  }
  async function makeStoryPng(index) {
    await document.fonts?.ready;
    await document.fonts?.load('16px "Genshin Impact"');
    const source = el("story-track").children[index];
    if (!source) throw new Error("Story card not found");
    const originalStyle = source.getAttribute("style");
    const wasHidden = getComputedStyle(source).display === "none";
    if (wasHidden) {
      source.style.setProperty("display", "block", "important");
      source.style.setProperty("position", "absolute", "important");
      source.style.setProperty("visibility", "visible", "important");
      source.style.setProperty("opacity", "0", "important");
      source.style.setProperty("transform", "none", "important");
    }
    let width, height, clone;
    try {
      width = source.offsetWidth || 510;
      height = source.offsetHeight || Math.round(width * 16 / 9);
      clone = await cloneStoryForExport(source);
    } finally {
      if (originalStyle === null) source.removeAttribute("style");
      else source.setAttribute("style", originalStyle);
    }
    clone.style.setProperty("width", `${width}px`, "important");
    clone.style.setProperty("height", `${height}px`, "important");
    clone.style.setProperty("flex", "none", "important");
    clone.style.setProperty("margin", "0", "important");
    clone.style.setProperty("position", "relative", "important");
    clone.style.setProperty("top", "auto", "important");
    clone.style.setProperty("left", "auto", "important");
    clone.style.setProperty("right", "auto", "important");
    clone.style.setProperty("bottom", "auto", "important");
    clone.style.setProperty("transform", "none", "important");
    clone.style.setProperty("box-shadow", "none", "important");
    clone.style.setProperty("display", "block", "important");
    clone.style.setProperty("visibility", "visible", "important");
    clone.style.setProperty("opacity", "1", "important");
    const markup = new XMLSerializer().serializeToString(clone);
    const fontData = await getGenshinFontDataUri();
    const fontStyle = fontData ? `<style>@font-face{font-family:'Genshin Impact';src:url('${fontData}') format('truetype');font-style:normal;font-weight:400}</style>` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml">${fontStyle}${markup}</div></foreignObject></svg>`;
    return svgToPng(svg, width, height);
  }
  function reserveMobileExportTab() {
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios) return null;
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.document.title = "Preparing Afterglow download";
      tab.document.body.textContent = "Preparing your Afterglow file…";
    }
    return tab;
  }
  async function saveBlob(blob,filename,fallbackTab = null) {
    const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
    if (!fallbackTab && (!navigator.userActivation || navigator.userActivation.isActive) && navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return "shared";
      } catch (error) {
        if (error?.name === "AbortError") return "cancelled";
      }
    }
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    if (fallbackTab && !fallbackTab.closed) {
      fallbackTab.location.replace(url);
      setTimeout(() => URL.revokeObjectURL(url),120000);
      return "opened";
    }
    link.href = url; link.download = filename; link.rel = "noopener";
    document.body.append(link); link.click(); link.remove();
    // Mobile browsers can defer consuming the blob URL until their download UI
    // opens, so give them more time before releasing it.
    setTimeout(() => URL.revokeObjectURL(url),120000);
    return "downloaded";
  }
  function cardFilename(index) { return `afterglow-${state.period.replace(/[^a-z0-9-]/gi,"-")}-card-${String(index+1).padStart(2,"0")}.png`; }
  async function downloadStoryCard(index) {
    if (state.downloadBusy || !state.lastStats) return;
    const fallbackTab = reserveMobileExportTab();
    state.downloadBusy = true;
    try {
      setStatus(`Preparing card ${index+1} of ${state.stories.length}…`);
      const result = await saveBlob(await makeStoryPng(index),cardFilename(index),fallbackTab);
      if (result === "cancelled") setStatus("Save cancelled.");
      else setStatus(`${result === "shared" ? "Opened share options for" : result === "opened" ? "Opened" : "Saved"} card ${index+1} of ${state.stories.length} as PNG${result === "opened" ? "; use Save Image in the new tab." : "."}`);
    } catch (error) { fallbackTab?.close(); setStatus(`Could not save this card: ${error.message}`); }
    finally { state.downloadBusy = false; }
  }
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function zipPngFiles(files) {
    const encoder = new TextEncoder(), localParts = [], centralParts = [];
    let localOffset = 0;
    const now = new Date(), dosTime = (now.getHours()<<11)|(now.getMinutes()<<5)|(Math.floor(now.getSeconds()/2));
    const dosDate = ((Math.max(1980,now.getFullYear())-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    for (const file of files) {
      const name = encoder.encode(file.name), data = new Uint8Array(file.bytes), checksum = crc32(data);
      const local = new Uint8Array(30+name.length), lv = new DataView(local.buffer);
      lv.setUint32(0,0x04034b50,true); lv.setUint16(4,20,true); lv.setUint16(6,0,true); lv.setUint16(8,0,true);
      lv.setUint16(10,dosTime,true); lv.setUint16(12,dosDate,true); lv.setUint32(14,checksum,true);
      lv.setUint32(18,data.length,true); lv.setUint32(22,data.length,true); lv.setUint16(26,name.length,true); lv.setUint16(28,0,true); local.set(name,30);
      localParts.push(local,data);
      const central = new Uint8Array(46+name.length), cv = new DataView(central.buffer);
      cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); cv.setUint16(6,20,true); cv.setUint16(8,0,true); cv.setUint16(10,0,true);
      cv.setUint16(12,dosTime,true); cv.setUint16(14,dosDate,true); cv.setUint32(16,checksum,true); cv.setUint32(20,data.length,true); cv.setUint32(24,data.length,true);
      cv.setUint16(28,name.length,true); cv.setUint16(30,0,true); cv.setUint16(32,0,true); cv.setUint16(34,0,true); cv.setUint16(36,0,true);
      cv.setUint32(38,0,true); cv.setUint32(42,localOffset,true); central.set(name,46); centralParts.push(central);
      localOffset += local.length + data.length;
    }
    const centralSize = centralParts.reduce((sum,part) => sum+part.length,0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0,0x06054b50,true); ev.setUint16(4,0,true); ev.setUint16(6,0,true);
    ev.setUint16(8,files.length,true); ev.setUint16(10,files.length,true); ev.setUint32(12,centralSize,true); ev.setUint32(16,localOffset,true); ev.setUint16(20,0,true);
    return new Blob([...localParts,...centralParts,end],{type:"application/zip"});
  }
  async function downloadAllStoryCards(button) {
    if (state.downloadBusy || !state.lastStats) return;
    const fallbackTab = reserveMobileExportTab();
    const originalButtonText = button?.textContent || "Download all cards";
    state.downloadBusy = true;
    if (button) { button.disabled = true; button.textContent = "Making your PNG pack…"; }
    const files = [];
    try {
      for (let index=0;index<state.stories.length;index++) {
        setStatus(`Rendering card ${index+1} of ${state.stories.length} for your PNG pack…`);
        const blob = await makeStoryPng(index);
        files.push({name:cardFilename(index),bytes:await blob.arrayBuffer()});
      }
      const zip = zipPngFiles(files);
      const result = await saveBlob(zip,`afterglow-${state.period.replace(/[^a-z0-9-]/gi,"-")}-all-cards.zip`,fallbackTab);
      if (result === "cancelled") setStatus("PNG pack sharing cancelled.");
      else setStatus(`${result === "shared" ? "Opened share options for" : result === "opened" ? "Opened" : "Saved"} all ${files.length} story cards as PNGs in one ZIP file.`);
    } catch (error) { fallbackTab?.close(); setStatus(`Could not prepare the PNG pack: ${error.message}`); }
    finally { state.downloadBusy = false; if (button) { button.disabled=false; button.textContent=originalButtonText; } }
  }

  async function loadUrlData() {
    const sources = params.getAll("data");
    if (!sources.length) return false;
    setStatus("Loading play archive from URL…");
    try {
      const results = await Promise.all(sources.map(async source => {
        const response = await fetch(source, { cache: "no-store" });
        if (!response.ok) throw new Error(`${source} returned ${response.status}`);
        return parseJsonl(await response.text());
      }));
      await acceptLoadedResults(results);
      return true;
    } catch (error) {
      setStatus(`Could not load archive URL: ${error.message}. You can still choose a local JSONL file.`);
      return false;
    }
  }
  function rememberServerMetadata(rows) {
    let changed = false, usersChanged = false;
    if (state.server && (state.serverName || state.serverIcon)) {
      const cached = state.serverMetadata[state.server] || {};
      const next = { ...cached, ...(state.serverName ? { name: state.serverName } : {}), ...(state.serverIcon ? { iconUrl: state.serverIcon } : {}) };
      if (next.name !== cached.name || next.iconUrl !== cached.iconUrl) {
        state.serverMetadata[state.server] = next;
        changed = true;
      }
    }
    for (const row of rows) {
      if (row.guild) {
        const cached = state.serverMetadata[row.guild] || {};
        const name = cached.name || row.guildName || "";
        const iconUrl = cached.iconUrl || row.guildIconUrl || "";
        if ((name && cached.name !== name) || (iconUrl && cached.iconUrl !== iconUrl)) {
          state.serverMetadata[row.guild] = { ...cached, ...(name ? { name } : {}), ...(iconUrl ? { iconUrl } : {}) };
          changed = true;
        }
        const resolved = state.serverMetadata[row.guild] || {};
        row.guildName ||= resolved.name || "";
        row.guildIconUrl ||= resolved.iconUrl || "";
      }

      if (row.user) {
        const user = state.userMetadata[row.user] || {};
        const name = user.name || row.userName || "";
        const avatarUrl = user.avatarUrl || row.avatarUrl || "";
        if ((name && user.name !== name) || (avatarUrl && user.avatarUrl !== avatarUrl)) {
          state.userMetadata[row.user] = { ...user, ...(name ? { name } : {}), ...(avatarUrl ? { avatarUrl } : {}) };
          usersChanged = true;
        }
        const resolvedUser = state.userMetadata[row.user];
        row.userName ||= resolvedUser.name || "";
        row.avatarUrl ||= resolvedUser.avatarUrl || "";
      }
    }
    if (changed) {
      try { localStorage.setItem("afterglow-server-metadata-v1", JSON.stringify(state.serverMetadata)); } catch { /* Storage may be disabled. */ }
    }
    if (usersChanged) {
      try { localStorage.setItem("afterglow-user-metadata-v1", JSON.stringify(state.userMetadata)); } catch { /* Storage may be disabled. */ }
    }
  }
  async function acceptLoadedResults(results) {
    await serverMetadataReady;
    state.events = mergePlayRows(results.flatMap(result => result.rows));
    for (const row of state.events) {
      const cached = state.trackGenreMetadata.get(trackGenreKey(row.artist, row.title));
      if (!cached || !Array.isArray(cached.genres)) continue;
      row.genres = [...new Map([...(row.genres || []), ...cached.genres]
        .map(name => [clean(name).toLowerCase(), clean(name)])).values()].filter(Boolean);
      row.genreMatchLevel = cached.matchLevel || "track";
      row.genreSource = cached.source || "track genre cache";
    }
    rememberServerMetadata(state.events);
    state.invalidRows = results.reduce((sum,result) => sum + result.invalid, 0);
    state.loaded = true;
    makePeriodOptions(state.events);
    renderProfileOptions();
    render(filteredRows());
  }
  function renderProfileOptions() {
    const picker = el("profile-picker"), current = el("profile-current"), options = el("profile-options");
    if (state.sharedView) { picker.hidden = true; state.profileChoices = []; return; }
    let profiles, selectedValue;
    if (state.ownerMode) {
      const servers = new Map(), users = new Map();
      for (const row of state.events) {
        if (row.guild) {
          const cached = state.serverMetadata[row.guild] || {};
          const profile = servers.get(row.guild) || { id: row.guild, value: `server:${row.guild}`, name: cached.name || row.guildName || `Server ${row.guild.slice(-4)}`, avatarUrl: cached.iconUrl || row.guildIconUrl || "", label: "OWNER · SERVER" };
          if (!profile.avatarUrl && row.guildIconUrl) profile.avatarUrl = row.guildIconUrl;
          if ((!profile.name || /^Server \d+$/.test(profile.name)) && row.guildName) profile.name = row.guildName;
          servers.set(row.guild, profile);
        }
        if (row.user) {
          const cached = state.userMetadata[row.user] || {};
          const profile = users.get(row.user) || { id: row.user, value: `user:${row.user}`, name: cached.name || row.userName || `User ${row.user.slice(-4)}`, avatarUrl: cached.avatarUrl || row.avatarUrl || defaultDiscordAvatar(row.user), label: "OWNER · USER" };
          if ((!profile.name || /^User \d+$/.test(profile.name)) && row.userName) profile.name = row.userName;
          if ((!profile.avatarUrl || profile.avatarUrl === defaultDiscordAvatar(row.user)) && row.avatarUrl) profile.avatarUrl = row.avatarUrl;
          users.set(row.user, profile);
        }
      }
      profiles = [{ value: "global", name: "All servers", avatarUrl: "", label: "GLOBAL" },
        ...[...servers.values()].sort((a,b) => a.name.localeCompare(b.name)),
        ...[...users.values()].sort((a,b) => a.name.localeCompare(b.name))];
      selectedValue = state.user ? `user:${state.user}` : state.server ? `server:${state.server}` : "global";
    } else {
      const metadata = state.userMetadata[state.listenerUser] || {};
      const memberships = Object.entries(metadata?.servers || {}).map(([id,member]) => ({
        id, name: state.serverMetadata[id]?.name || member.name || `Server ${id.slice(-4)}`,
        avatarUrl: state.serverMetadata[id]?.iconUrl || member.avatarUrl || ""
      })).sort((a,b) => a.name.localeCompare(b.name));
      if (!state.listenerUser || !memberships.length) { picker.hidden = true; return; }
      profiles = [{ value: "user", id: state.listenerUser, name: state.userName || metadata.name || `User ${state.listenerUser.slice(-4)}`, avatarUrl: state.userAvatar || metadata.avatarUrl || defaultDiscordAvatar(state.listenerUser), label: "PERSONAL" },
        ...memberships.map(server => ({ ...server, value: `server:${server.id}`, label: "SERVER" }))];
      selectedValue = !state.user && state.server && memberships.some(server => server.id === state.server) ? `server:${state.server}` : "user";
    }
    if (!state.ownerMode && !profiles?.length) { picker.hidden = true; return; }
    picker.hidden = false;
    state.profileChoices = profiles;
    state.profileSelected = selectedValue;
    const selected = profiles.find(profile => profile.value === selectedValue) || profiles[0];
    const avatarMarkup = (profile, extra = "") => profile.avatarUrl
      ? `<img class="profile-avatar ${extra}" src="${escapeHtml(profile.avatarUrl)}" alt="" loading="lazy">`
      : `<span class="profile-avatar profile-avatar-fallback ${extra}" aria-hidden="true">${escapeHtml([...profile.name][0]?.toUpperCase() || "♫")}</span>`;
    current.innerHTML = `${avatarMarkup(selected)}<span class="profile-current-text"><small>${state.ownerMode ? "OWNER VIEW · VIEW AS" : "VIEW AS"}</small><b>${escapeHtml(selected.name)}</b></span><span class="profile-chevron" aria-hidden="true">⌄</span>`;
    options.innerHTML = `${state.ownerMode ? `<label class="profile-search-wrap"><span>SEARCH PROFILES</span><input class="profile-search" id="profile-search" type="search" placeholder="Name or ID" autocomplete="off"></label>` : ""}<div class="profile-options-list" id="profile-options-list" role="listbox" aria-label="Available profiles"></div>`;
    renderProfileChoiceList("");
    options.hidden = true;
    current.setAttribute("aria-expanded", "false");
  }
  function renderProfileChoiceList(search) {
    const list = el("profile-options-list");
    if (!list) return;
    const query = clean(search).toLocaleLowerCase();
    const matches = state.profileChoices.filter(profile => !query || `${profile.name} ${profile.id || ""}`.toLocaleLowerCase().includes(query));
    const limit = query ? 100 : 40;
    const avatarMarkup = profile => profile.avatarUrl
      ? `<img class="profile-avatar" src="${escapeHtml(profile.avatarUrl)}" alt="" loading="lazy">`
      : `<span class="profile-avatar profile-avatar-fallback" aria-hidden="true">${escapeHtml([...profile.name][0]?.toUpperCase() || "♫")}</span>`;
    list.innerHTML = matches.slice(0, limit).map(profile => `<button class="profile-option" type="button" role="option" aria-selected="${profile.value === state.profileSelected}" data-profile-value="${escapeHtml(profile.value)}">${avatarMarkup(profile)}<span><small>${profile.label}${state.ownerMode && profile.id ? ` · ${escapeHtml(profile.id)}` : ""}</small><b>${escapeHtml(profile.name)}</b></span></button>`).join("")
      || `<p class="profile-no-match">No profiles match that search.</p>`;
    if (matches.length > limit) list.insertAdjacentHTML("beforeend", `<p class="profile-no-match">${matches.length - limit} more matches. Refine your search.</p>`);
  }
  async function loadDefaultArchive() {
    const filenames = ["imported-discord-plays.jsonl", "play-history.jsonl"];
    const archiveUrls = filenames.map(filename => new URL(`resources/utils/${filename}`, window.location.href));
    setStatus("Loading imported Discord plays and recent player history…");
    try {
      const [discordResponse, playerResponse] = await Promise.all(archiveUrls.map(url => fetch(url, { cache: "no-store" })));
      if (!discordResponse.ok) throw new Error(`imported Discord archive returned HTTP ${discordResponse.status}`);
      const discordText = await discordResponse.text();
      const playerText = playerResponse.ok ? await playerResponse.text() : "";
      await acceptLoadedResults([
        parseJsonl(discordText, "discord"),
        parseJsonl(playerText, "player")
      ]);
      return true;
    } catch (error) {
      state.loaded = false;
      el("dashboard").hidden = true;
      setStatus(`Could not load the play archives (${error.message}). Serve the site over HTTP and check resources/utils/.`);
      return false;
    }
  }
  el("profile-current").addEventListener("click", () => {
    const options = el("profile-options"), open = options.hidden;
    options.hidden = !open;
    el("profile-current").setAttribute("aria-expanded", String(open));
  });
  el("profile-picker").addEventListener("click", event => {
    const option = event.target.closest("[data-profile-value]");
    if (!option) return;
    const value = option.dataset.profileValue;
    const profile = state.profileChoices.find(item => item.value === value);
    closeStoryViewer();
    state.currentStory = 0;
    state.lastSoundtrackUri = "";
    if (value === "global") {
      state.user = ""; state.server = ""; state.listenerUser = "";
      state.userName = ""; state.userAvatar = ""; state.serverName = ""; state.serverIcon = "";
    } else if (value.startsWith("user:")) {
      state.user = value.slice("user:".length); state.server = ""; state.listenerUser = state.user;
      state.userName = profile?.name || ""; state.userAvatar = profile?.avatarUrl || "";
      state.serverName = ""; state.serverIcon = "";
    } else if (value === "user") {
      state.user = state.listenerUser; state.server = "";
      state.serverName = ""; state.serverIcon = "";
    } else {
      state.server = value.slice("server:".length); state.user = "";
      if (state.ownerMode) state.listenerUser = "";
      state.serverName = profile?.name || ""; state.serverIcon = profile?.avatarUrl || "";
      state.userName = ""; state.userAvatar = "";
    }
    el("profile-options").hidden = true;
    el("profile-current").setAttribute("aria-expanded", "false");
    renderProfileOptions();
    updateUrl(); render(filteredRows());
  });
  document.addEventListener("input", event => {
    if (event.target.matches("#profile-search")) renderProfileChoiceList(event.target.value);
  });
  document.addEventListener("click", event => {
    if (!el("profile-picker").contains(event.target)) {
      el("profile-options").hidden = true;
      el("profile-current").setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("click", event => {
    const mute = event.target.closest("[data-toggle-mute]");
    if (mute) setSoundtrackMuted(!state.soundtrackMuted);
    const replay = event.target.closest("[data-replay-story]");
    if (replay) { goToStory(0); return; }
    const switchProfile = event.target.closest("[data-view-profile]");
    if (switchProfile) {
      if (switchProfile.disabled || el("profile-picker").hidden) return;
      closeStoryViewer();
      el("profile-options").hidden = false;
      el("profile-current").setAttribute("aria-expanded", "true");
      el("profile-current").focus();
      return;
    }
    const shareStory = event.target.closest("[data-share-story]");
    if (shareStory) { shareCurrentView(); return; }
    const exitViewer = event.target.closest("[data-exit-viewer]");
    if (exitViewer) { closeStoryViewer(); return; }
    const saveCard = event.target.closest("[data-save-story]");
    if (saveCard) downloadStoryCard(Number(saveCard.dataset.saveStory));
    const saveAll = event.target.closest("[data-download-all]");
    if (saveAll) downloadAllStoryCards(saveAll);
    const progress = event.target.closest(".progress-segment");
    if (progress) goToStory([...el("story-progress").children].indexOf(progress));
  });
  el("story-prev").addEventListener("click", () => goToStory(state.currentStory - 1));
  el("story-next").addEventListener("click", () => goToStory(state.currentStory + 1));
  el("story-viewport").addEventListener("scroll", () => {
    clearTimeout(state.scrollTimeout);
    state.scrollTimeout = setTimeout(() => setCurrentStory(nearestStoryIndex()), 110);
  }, { passive: true });
  let touchStart = null;
  el("story-viewport").addEventListener("touchstart", event => {
    const touch = event.changedTouches[0];
    touchStart = { x: touch.clientX, y: touch.clientY, inScrollableList: !!event.target.closest(".story-long-list, .month-story-list, .day-story-chart, .server-users-list") };
  }, { passive: true });
  el("story-viewport").addEventListener("touchend", event => {
    if (!touchStart) return;
    const touch = event.changedTouches[0], dx = touch.clientX - touchStart.x, dy = touch.clientY - touchStart.y;
    const inScrollableList = touchStart.inScrollableList;
    touchStart = null;
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.1)
      goToStory(nearestStoryIndex());
    else if (!inScrollableList && Math.abs(dy) > 52 && Math.abs(dy) > Math.abs(dx) * 1.15)
      goToStory(state.currentStory + (dy < 0 ? 1 : -1));
  }, { passive: true });
  function closeStoryViewer(fromBackNavigation = false) {
    const dashboard = el("dashboard");
    state.viewerOpen = false;
    state.soundtrackEnabled = false;
    stopStoryTrack();
    dashboard.classList.remove("story-fullscreen");
    document.body.classList.remove("viewer-open");
    dashboard.hidden = true;
    el("story-launch").hidden = !state.loaded || !state.lastStats?.rows?.length;
    el("fullscreen-toggle").setAttribute("aria-pressed", "false");
    if (document.fullscreenElement === dashboard) document.exitFullscreen?.().catch(() => {});
    if (state.viewerHistoryPushed) {
      state.viewerHistoryPushed = false;
      if (!fromBackNavigation) history.back();
    }
  }
  function toggleStoryFullscreen(force) {
    const dashboard = el("dashboard"), enter = force ?? !dashboard.classList.contains("story-fullscreen");
    if (enter) {
      if (!state.viewerOpen && !state.viewerHistoryPushed) {
        history.pushState({ ...(history.state || {}), afterglowViewer: true }, "", location.href);
        state.viewerHistoryPushed = true;
      }
      state.viewerOpen = true;
      dashboard.hidden = false;
      el("story-launch").hidden = true;
      dashboard.classList.add("story-fullscreen");
      document.body.classList.add("viewer-open");
      const shouldStart = !state.soundtrackEnabled;
      state.soundtrackEnabled = true;
      el("fullscreen-toggle").setAttribute("aria-pressed","true");
      el("fullscreen-toggle").innerHTML = `<span class="sound-icon" aria-hidden="true">${audioIcon(state.soundtrackMuted)}</span> Exit viewer`;
      if (shouldStart) requestCurrentStoryTrack();
      if (dashboard.requestFullscreen && !document.fullscreenElement)
        dashboard.requestFullscreen().catch(() => {});
    } else {
      closeStoryViewer();
    }
    requestAnimationFrame(() => {
      goToStory(state.currentStory, false);
    });
  }
  el("launch-button").addEventListener("click", () => toggleStoryFullscreen(true));
  el("fullscreen-toggle").addEventListener("click", () => toggleStoryFullscreen());
  window.addEventListener("popstate", () => {
    if (state.viewerOpen) closeStoryViewer(true);
  });
  el("fullscreen-toggle").querySelector(".sound-icon").innerHTML = audioIcon(state.soundtrackMuted);
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement !== el("dashboard") && el("dashboard").classList.contains("story-fullscreen"))
      toggleStoryFullscreen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && el("dashboard").classList.contains("story-fullscreen") && !document.fullscreenElement) {
      toggleStoryFullscreen(false); return;
    }
    if (event.target.matches("input,textarea,select,button")) return;
    if (event.key === "ArrowRight") goToStory(state.currentStory + 1);
    else if (event.key === "ArrowLeft") goToStory(state.currentStory - 1);
  });
  el("share-button").addEventListener("click", shareCurrentView);

  if (state.server || state.user) setStatus(`Preparing ${scopeDescription()}…`);
  if (!params.getAll("data").length) loadDefaultArchive(state.source);
  else loadUrlData();
})();

