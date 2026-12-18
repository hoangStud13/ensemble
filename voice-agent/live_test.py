"""Opt-in live test. Send a synthetic English WAV to a disposable LiveKit room."""
import asyncio
import json
import sys
import urllib.request
import wave
from pathlib import Path

from livekit import rtc


def read_wav(path):
    with wave.open(path, "rb") as wav:
        rate = wav.getframerate()
        assert wav.getnchannels() == 1 and wav.getsampwidth() == 2
        return rate, wav.readframes(wav.getnframes())


async def run(path, follow_up=None):
    rate, audio = read_wav(path)
    origin = "http://127.0.0.1:5173"
    req = urllib.request.Request(origin + "/api/voice/session", data=b"", headers={
        "Origin": origin, "X-Ensemble-Voice": "1",
    })
    with urllib.request.urlopen(req, timeout=6) as response:
        config = json.load(response)
    board = await asyncio.create_subprocess_exec(
        "node", "tests/voice-board.mjs", cwd=Path(__file__).resolve().parents[1] / "frontend",
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
    )
    room = rtc.Room()
    source = rtc.AudioSource(rate, 1)
    ready = asyncio.Event()
    passed = asyncio.Event()
    edited = asyncio.Event()
    board_lock = asyncio.Lock()

    async def command(data):
        payload = json.loads(data.payload)
        action = payload.get("action")
        print("Board RPC:", action, flush=True)
        if action == "context":
            return json.dumps({"terms": ["Test", "Alex"]})
        if action == "ready":
            ready.set()
            return "{}"
        # A single spoken turn may trigger several concurrent tool calls.
        async with board_lock:
            board.stdin.write((json.dumps(payload) + "\n").encode())
            await board.stdin.drain()
            result = json.loads(await board.stdout.readline())
        print("Isolated board:", result, flush=True)
        if (result.get("count") == 1 and result.get("priority") == "hoch"
                and result.get("assignee") == "Alex" and "menu" in result["title"].lower()):
            passed.set()
        if (passed.is_set() and result.get("count") == 1 and result.get("key") == "TES-1"
                and result.get("priority") == "niedrig" and result.get("assignee") == "Tester"):
            edited.set()
        return json.dumps(result)

    async def speak(clip):
        samples = rate // 50
        pcm = bytes(rate * 3) + clip + bytes(rate * 5)
        for offset in range(0, len(pcm), samples * 2):
            chunk = pcm[offset:offset + samples * 2].ljust(samples * 2, b"\0")
            await source.capture_frame(rtc.AudioFrame(chunk, rate, 1, samples))
        await source.wait_for_playout()

    try:
        await asyncio.wait_for(room.connect(config["url"], config["token"]), 15)
        room.local_participant.register_rpc_method("ensemble.board", command)
        track = rtc.LocalAudioTrack.create_audio_track("test", source)
        await room.local_participant.publish_track(track, rtc.TrackPublishOptions(
            source=rtc.TrackSource.SOURCE_MICROPHONE))
        print("LiveKit connected", flush=True)
        await asyncio.wait_for(ready.wait(), 50)
        await speak(audio)
        await asyncio.wait_for(passed.wait(), 24)
        print("PASS: voice to assigned high-priority ticket", flush=True)
        if follow_up:
            rate2, second = read_wav(follow_up)
            assert rate2 == rate
            await asyncio.sleep(4)
            await speak(second)
            await asyncio.wait_for(edited.wait(), 24)
            print("PASS: changed priority and reassigned same ticket", flush=True)
        await asyncio.sleep(2)
    finally:
        await room.disconnect()
        await source.aclose()
        board.stdin.close()
        await asyncio.wait_for(board.wait(), 8)


if __name__ == "__main__":
    asyncio.run(run(*sys.argv[1:]))
