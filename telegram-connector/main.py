import asyncio
import hashlib
import hmac
import json
import logging
import os
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import boto3
import requests
from telethon import TelegramClient, events
from telethon.sessions import StringSession

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
log = logging.getLogger("telegram-video-source")

API_BASE = os.environ["VITAMIN_API_BASE"].rstrip("/")
WEBHOOK_SECRET = os.environ["TELEGRAM_INGEST_WEBHOOK_SECRET"]
API_ID = int(os.environ["TELEGRAM_API_ID"])
API_HASH = os.environ["TELEGRAM_API_HASH"]
ACCOUNTS = json.loads(os.environ["TELEGRAM_ACCOUNTS_JSON"])
R2_BUCKET = os.environ["R2_BUCKET"]
R2_ENDPOINT_URL = os.environ["R2_ENDPOINT_URL"]
R2_PUBLIC_BASE_URL = os.environ["R2_PUBLIC_BASE_URL"].rstrip("/") + "/"
POLL_SECONDS = int(os.getenv("SOURCE_POLL_SECONDS", "30"))
MAX_VIDEO_BYTES = int(os.getenv("MAX_VIDEO_BYTES", str(10 * 1024 * 1024 * 1024)))

s3 = boto3.client(
    "s3",
    endpoint_url=R2_ENDPOINT_URL,
    aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
    aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
    region_name="auto",
)

clients: dict[str, TelegramClient] = {}
registered_handlers: dict[tuple[str, str], tuple[TelegramClient, Any]] = {}


def signature(value: bytes) -> str:
    return hmac.new(WEBHOOK_SECRET.encode(), value, hashlib.sha256).hexdigest()


def signed_get(path: str) -> dict[str, Any]:
    timestamp = str(int(time.time()))
    signed = f"{timestamp}.GET.{path}".encode()
    response = requests.get(
        API_BASE + path,
        headers={
            "x-ingest-timestamp": timestamp,
            "x-ingest-signature": signature(signed),
        },
        timeout=20,
    )
    response.raise_for_status()
    return response.json()


def send_event(payload: dict[str, Any]) -> None:
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
    timestamp = str(int(time.time()))
    response = requests.post(
        API_BASE + "/api/telegram/ingest/webhook",
        data=raw,
        headers={
            "content-type": "application/json",
            "x-ingest-timestamp": timestamp,
            "x-ingest-signature": signature(timestamp.encode() + b"." + raw),
        },
        timeout=30,
    )
    response.raise_for_status()


def upload_hls(directory: Path, prefix: str) -> str:
    for item in sorted(directory.iterdir()):
        if not item.is_file():
            continue
        content_type = "application/vnd.apple.mpegurl" if item.suffix == ".m3u8" else "video/mp2t"
        s3.upload_file(
            str(item),
            R2_BUCKET,
            f"{prefix}/{item.name}",
            ExtraArgs={"ContentType": content_type, "CacheControl": "public, max-age=31536000, immutable"},
        )
    return urljoin(R2_PUBLIC_BASE_URL, f"{prefix}/master.m3u8")


async def process_video(client: TelegramClient, source: dict[str, Any], message: Any) -> None:
    file = getattr(message, "file", None)
    mime = getattr(file, "mime_type", None) if file else None
    size = getattr(file, "size", None) if file else None
    if not message.media or not (message.video or (mime and mime.startswith("video/"))):
        return
    if size and size > MAX_VIDEO_BYTES:
        log.warning("Skipping oversized video source=%s message=%s", source["id"], message.id)
        return

    with tempfile.TemporaryDirectory(prefix="vitamin-telegram-") as temp:
        root = Path(temp)
        original = root / "source-media"
        downloaded = await client.download_media(message, file=str(original))
        if not downloaded:
            return
        output = root / "hls"
        output.mkdir()
        segment_pattern = str(output / "segment_%05d.ts")
        command = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(downloaded),
            "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast",
            "-c:a", "aac", "-b:a", "128k", "-f", "hls", "-hls_time", "6",
            "-hls_playlist_type", "vod", "-hls_segment_filename", segment_pattern,
            str(output / "master.m3u8"),
        ]
        await asyncio.to_thread(subprocess.run, command, check=True, timeout=60 * 60)
        item_id = str(uuid.uuid4())
        prefix = f"telegram/{source['id']}/{item_id}"
        playback_url = upload_hls(output, prefix)
        peer_ref = str(source["telegram_peer_ref"])
        send_event({
            "eventId": str(uuid.uuid4()),
            "sourceId": source["id"],
            "eventType": "media.ready",
            "telegramMessageRef": f"{peer_ref}:{message.id}",
            "title": (message.message or f"Telegram video {message.id}")[:240],
            "description": "Imported from an authorized Telegram source.",
            "mimeType": mime or "video/mp4",
            "durationSeconds": int(getattr(file, "duration", 0) or 0),
            "fileSizeBytes": int(size or 0),
            "playbackUrl": playback_url,
            "playbackType": "hls",
        })
        log.info("Processed Telegram video source=%s message=%s", source["id"], message.id)


async def ensure_source(source: dict[str, Any]) -> None:
    account_key = source.get("connector_ref") or "default"
    account_config = ACCOUNTS.get(account_key)
    if not account_config:
        log.error("No configured Telegram account for connector_ref=%s", account_key)
        return
    if isinstance(account_config, str):
        session_string, bot_token = account_config, None
    else:
        session_string = account_config.get("session")
        bot_token = account_config.get("bot_token")
    client = clients.get(account_key)
    if client is None:
        client = TelegramClient(StringSession(session_string or ""), API_ID, API_HASH)
        await client.connect()
        if bot_token:
            await client.start(bot_token=bot_token)
        elif not await client.is_user_authorized():
            raise RuntimeError(f"Telegram account {account_key} is not authorized; provision a valid StringSession.")
        clients[account_key] = client

    handler_key = (account_key, source["id"])
    if handler_key not in registered_handlers:
        peer = await client.get_entity(source["telegram_peer_ref"])

        async def handle(event: Any) -> None:
            try:
                if source["ingest_mode"] in ("library", "both"):
                    await process_video(client, source, event.message)
            except Exception:
                log.exception("Telegram media ingest failed source=%s", source["id"])
                try:
                    send_event({
                        "eventId": str(uuid.uuid4()),
                        "sourceId": source["id"],
                        "eventType": "source.error",
                        "errorCode": "media_ingest_failed",
                    })
                except Exception:
                    log.exception("Unable to report connector error")

        client.add_event_handler(handle, events.NewMessage(chats=peer))
        registered_handlers[handler_key] = (client, handle)

    send_event({
        "eventId": str(uuid.uuid4()),
        "sourceId": source["id"],
        "eventType": "source.heartbeat",
    })
    log.info("Telegram source connected id=%s type=%s mode=%s", source["id"], source["source_type"], source["ingest_mode"])


async def main() -> None:
    if len(WEBHOOK_SECRET) < 32:
        raise RuntimeError("TELEGRAM_INGEST_WEBHOOK_SECRET must contain at least 32 characters")
    try:
        while True:
            try:
                manifest = signed_get("/api/telegram/connector/sources")
                enabled_sources = manifest.get("items", [])
                desired = {(source.get("connector_ref") or "default", source["id"]) for source in enabled_sources}
                for source in enabled_sources:
                    await ensure_source(source)
                for key, (client, handler) in list(registered_handlers.items()):
                    if key not in desired:
                        client.remove_event_handler(handler)
                        registered_handlers.pop(key, None)
            except Exception:
                log.exception("Source manifest refresh failed")
            await asyncio.sleep(POLL_SECONDS)
    finally:
        await asyncio.gather(*(client.disconnect() for client in clients.values() if client.is_connected()), return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
