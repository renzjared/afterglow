import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
UTILS = ROOT / "resources" / "utils"
CACHE = UTILS / "server-metadata.json"
USER_CACHE = UTILS / "user-metadata.json"
ARCHIVES = ("imported-discord-plays.jsonl", "play-history.jsonl")


def main():
    UTILS.mkdir(parents=True, exist_ok=True)
    try:
        metadata = json.loads(CACHE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        metadata = {}
    try:
        users = json.loads(USER_CACHE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        users = {}

    newest = {}
    for filename in ARCHIVES:
        path = UTILS / filename
        if not path.exists():
            continue
        with path.open(encoding="utf-8") as archive:
            for line in archive:
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                guild_id = str(row.get("guildId") or row.get("serverId") or row.get("archiveChannelGuildId") or "")
                if not guild_id:
                    continue
                name = row.get("guildName") or row.get("archiveChannelGuildName")
                icon = row.get("guildIconUrl") or row.get("archiveChannelGuildIconUrl")
                if not name and not icon:
                    continue
                timestamp = str(row.get("playedAt") or row.get("timestamp") or "")
                if timestamp < newest.get(guild_id, ""):
                    continue
                newest[guild_id] = timestamp
                cached = metadata.get(guild_id, {})
                if name:
                    cached.setdefault("name", name)
                if icon:
                    cached.setdefault("iconUrl", icon)
                metadata[guild_id] = cached

                user_id = str(row.get("userId") or row.get("requesterId") or "")
                if user_id:
                    user_name = row.get("userName") or row.get("requesterName")
                    user_avatar = row.get("userAvatarUrl") or row.get("requesterAvatarUrl") or row.get("avatarUrl")
                    user = users.setdefault(user_id, {})
                    user.setdefault("name", user_name)
                    user.setdefault("avatarUrl", user_avatar)
                    if guild_id:
                        member = user.setdefault("servers", {}).setdefault(guild_id, {})
                        member.setdefault("name", user_name)
                        member.setdefault("avatarUrl", user_avatar)

    CACHE.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    USER_CACHE.write_text(json.dumps(users, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated server metadata for {len(metadata)} servers and user metadata for {len(users)} users.")


if __name__ == "__main__":
    main()
