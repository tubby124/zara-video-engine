#!/usr/bin/env python3
# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""cinematic-short renderer: JSON timeline in, 1080x1920 30fps short out, loudness pass last.

This is the ContentSkills port of the box short-template (/workspace/video-kit/short-template/render.py).
The box code was not on this machine when this was written (2026-11-30); the interface below was designed
from SHORT-FACTORY.md, VIDEO-LESSONS.md (RIPE v4, EMBER, LANTERN) and the SUNBEARER v1 build/edl.json.
TODO(short-template): diff against the box render.py and fold in anything it does that this does not
(comic bursts, day labels). See templates/cinematic-short/README.md.

Stdlib only + ffmpeg/ffprobe on PATH.

    python3 render.py timeline.json --out <dir>            # render out/cut.mp4 (+ cut.report.json)
    python3 render.py timeline.json --check                # validate the timeline only
    python3 render.py --loudness-only in.mp4 out.mp4       # just the separate loudness pass
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

W, H, FPS = 1080, 1920, 30
DEFAULT_LOUDNESS = {"target": -14.0, "tp": -2.0, "lra": 11.0, "limit": 0.79}


# --------------------------------------------------------------------------- validation

def _num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def validate(tl: dict, base: Path | None = None, check_files: bool = True) -> tuple[list[str], list[str]]:
    """Return (errors, warnings) for a timeline. Pure: no ffmpeg needed."""
    errors: list[str] = []
    warns: list[str] = []
    clips = tl.get("clips")
    if not isinstance(clips, list) or not clips:
        return ["timeline needs a non-empty \"clips\" list"], warns

    def exists(p: str) -> bool:
        if not check_files or base is None:
            return True
        q = Path(p)
        return (q if q.is_absolute() else base / q).exists()

    total = 0.0
    for i, c in enumerate(clips):
        tag = f"clips[{i}]" + (f" ({c.get('shot')})" if c.get("shot") else "")
        if not isinstance(c.get("src"), str):
            errors.append(f"{tag}: needs \"src\"")
            continue
        if not exists(c["src"]):
            errors.append(f"{tag}: file not found: {c['src']}")
        if "segments" in c:  # warp-skip: keep [a, b] pieces of one take, drop the AI warp between them (INHALE P1 S07)
            segs = c["segments"]
            if "out" in c or "in" in c:
                errors.append(f"{tag}: give \"segments\" or \"in\"/\"out\", not both")
                continue
            if not (isinstance(segs, list) and segs and all(
                    isinstance(g, list) and len(g) == 2 and all(_num(v) for v in g) and 0 <= g[0] < g[1] for g in segs)):
                errors.append(f"{tag}: \"segments\" must be a non-empty list of [a, b] source seconds with 0 <= a < b")
                continue
            span = sum(g[1] - g[0] for g in segs)
        else:
            a, b = c.get("in", 0.0), c.get("out")
            if not _num(a) or not _num(b) or b <= a:
                errors.append(f"{tag}: needs numeric \"in\" < \"out\" (source seconds) or \"segments\"")
                continue
            span = b - a
        speed = c.get("speed", 1.0)
        if not _num(speed) or speed <= 0:
            errors.append(f"{tag}: \"speed\" must be > 0")
            continue
        used = span / speed
        total += used
        if used > 5.0:
            warns.append(f"{tag}: {used:.2f}s on screen; SHORT-FACTORY uses 3.5-5s per shot. Trim to the action (dead-tail rule).")
        if used < 0.8:
            warns.append(f"{tag}: only {used:.2f}s on screen; check it still reads at phone width.")
        z = c.get("zoom")
        if z is not None and not (isinstance(z, list) and len(z) == 2 and all(_num(v) and v >= 1.0 for v in z)):
            errors.append(f"{tag}: \"zoom\" must be [z0, z1] with both >= 1.0")
        f = c.get("focus")
        if f is not None and not (isinstance(f, list) and len(f) == 2 and all(_num(v) and 0.0 <= v <= 1.0 for v in f)):
            errors.append(f"{tag}: \"focus\" must be [fx, fy] with both in 0..1 (0.5, 0.5 is the centre)")
    tail = tl.get("black_tail", 0.0)
    if not _num(tail) or tail < 0:
        errors.append("\"black_tail\" must be >= 0 seconds")
        tail = 0.0
    total += tail
    if total < 24 or total > 65:
        warns.append(f"picture runs {total:.2f}s; a cinematic short is 24-60s (sweet spot 25-35s).")

    for i, card in enumerate(tl.get("cards", []) or []):
        tag = f"cards[{i}]"
        if not card.get("png") and not card.get("text"):
            errors.append(f"{tag}: needs \"png\" (a transparent 1080x1920 PNG) or \"text\"")
        if card.get("png") and not exists(card["png"]):
            errors.append(f"{tag}: file not found: {card['png']}")
        a, b = card.get("in"), card.get("out")
        if not _num(a) or not _num(b) or b <= a:
            errors.append(f"{tag}: needs numeric \"in\" < \"out\" (timeline seconds)")
        elif b > total + 0.01:
            errors.append(f"{tag}: ends at {b}s, after the picture ({total:.2f}s)")
        if card.get("text") and len(str(card["text"]).split()) > 8:
            warns.append(f"{tag}: {len(str(card['text']).split())} words; title cards stay <= 8 words.")
        if card.get("position", "top") not in ("top", "center"):
            errors.append(f"{tag}: \"position\" must be \"top\" or \"center\"")
        if "y" in card and not (_num(card["y"]) and 0 <= card["y"] <= 1):
            errors.append(f"{tag}: \"y\" must be a fraction of the frame height (0..1)")

    for key, spec in (("shake", SHAKE), ("flash", FLASH)):
        for i, e in enumerate(tl.get(key, []) or []):
            if not isinstance(e, dict) or not _num(e.get("t")) or e["t"] < 0:
                errors.append(f"{key}[{i}]: needs \"t\" >= 0 (timeline seconds)")
                continue
            for name, (default, lo, hi, lo_open, hi_open) in spec.items():
                v = e.get(name, default)
                ok = _num(v) and (v > lo if lo_open else v >= lo) and (v < hi if hi_open else v <= hi)
                if not ok:
                    errors.append(f"{key}[{i}]: \"{name}\" must be in {'(' if lo_open else '['}{lo:g}, {hi:g}{')' if hi_open else ']'}")
            if key == "flash" and flash_color(e.get("color", "white")) is None:
                errors.append(f"flash[{i}]: \"color\" must be white, gold, black or #RRGGBB")
            if e["t"] > total:
                warns.append(f"{key}[{i}]: at {e['t']}s, after the picture ({total:.2f}s)")

    cap = tl.get("captions")
    if cap is not None:
        cap_errors = validate_captions(cap)
        errors.extend(cap_errors)
        groups = []
        if not cap_errors:
            try:
                groups = caption_groups(tl, base) if (check_files or "groups" in cap) else []
            except (OSError, ValueError, KeyError, TypeError) as e:
                errors.append(f"captions: {e}")
        cap_y = float(cap.get("y", 0.76))
        for i, card in enumerate(tl.get("cards", []) or []):
            if card.get("png") and "y" not in card:
                continue  # a full-frame PNG: its layout is its own
            cy = float(card.get("y", 0.5 if card.get("position") == "center" else 0.138))
            if abs(cy - cap_y) >= 0.12 or not (_num(card.get("in")) and _num(card.get("out"))):
                continue
            if any(g["in"] < card["out"] and card["in"] < g["out"] for g in groups):
                warns.append(f"cards[{i}]: sits at y {cy:g}, within 0.12 of the captions (y {cap_y:g}) while both are "
                             "on screen; move one")

    for i, g in enumerate(tl.get("glow", []) or []):
        if not _num(g.get("t")) or not _num(g.get("dur", 0.6)) or g.get("dur", 0.6) <= 0:
            errors.append(f"glow[{i}]: needs numeric \"t\" and \"dur\" > 0")
        elif not 0 < g.get("amount", 0.5) <= 1.5:
            errors.append(f"glow[{i}]: \"amount\" must be in (0, 1.5]")

    audio = tl.get("audio") or {}
    for key in ("vo", "sfx"):
        for i, a in enumerate(audio.get(key, []) or []):
            if not isinstance(a.get("file"), str):
                errors.append(f"audio.{key}[{i}]: needs \"file\"")
            elif not exists(a["file"]):
                errors.append(f"audio.{key}[{i}]: file not found: {a['file']}")
            if not _num(a.get("t")) or a["t"] < 0:
                errors.append(f"audio.{key}[{i}]: needs \"t\" >= 0 (timeline seconds)")
    music = audio.get("music")
    if music:
        if not isinstance(music.get("file"), str):
            errors.append("audio.music: needs \"file\"")
        elif not exists(music["file"]):
            errors.append(f"audio.music: file not found: {music['file']}")
        if ("swell_at" in music) != ("swell_in_file" in music):
            errors.append("audio.music: give both \"swell_at\" (timeline s) and \"swell_in_file\" (music s), or neither")
    for i, win in enumerate(audio.get("silence", []) or []):
        if not (isinstance(win, list) and len(win) == 2 and all(_num(v) for v in win) and win[1] > win[0]):
            errors.append(f"audio.silence[{i}]: must be [t0, t1] with t1 > t0")

    loud = {**DEFAULT_LOUDNESS, **(tl.get("loudness") or {})}
    if not -24 <= loud["target"] <= -9:
        errors.append("loudness.target must be between -24 and -9 LUFS")
    if not loud["tp"] <= -1.0:
        warns.append("loudness.tp above -1 dBTP; AAC adds ~1 dB of true peak (VIDEO-LESSONS).")
    return errors, warns


# name: (default, low, high, low_open, high_open)
SHAKE = {"dur": (0.16, 0.0, 1.5, True, False), "px": (18.0, 1.0, 80.0, True, False), "freq": (28.0, 4.0, 60.0, True, True)}
FLASH = {"dur": (0.07, 0.0, 0.5, True, False), "amount": (0.85, 0.0, 1.0, True, False)}
FLASH_COLORS = {"white": "white", "gold": "0xFFD26A", "black": "black"}


def flash_color(c) -> str | None:
    """ffmpeg colour for a flash, or None if it is not one we allow."""
    if not isinstance(c, str):
        return None
    if c.lower() in FLASH_COLORS:
        return FLASH_COLORS[c.lower()]
    return "0x" + c[1:].upper() if re.fullmatch(r"#[0-9A-Fa-f]{6}", c) else None


def music_offset(music: dict) -> float:
    """Seconds into the music file that play at timeline t = music.t.
    With swell_at/swell_in_file the cue is shifted so its swell lands on the action (LANTERN lesson)."""
    t0 = float(music.get("t", 0.0))
    if "swell_at" in music:
        off = float(music["swell_in_file"]) - (float(music["swell_at"]) - t0)
        return max(0.0, off)
    return float(music.get("offset", 0.0))


def glow_expr(pulses: list[dict]) -> str:
    """Sum of gaussian pulses over time T, for blend's all_expr (screen-blend weight)."""
    terms = []
    for g in pulses:
        t, d, a = float(g["t"]), float(g.get("dur", 0.6)), float(g.get("amount", 0.5))
        s = max(d / 4.0, 0.05)  # pulse spans ~ +-2 sigma
        terms.append(f"{a:.4f}*exp(-pow((T-{t + d / 2:.4f})/{s:.4f},2))")
    return "+".join(terms) if terms else "0"


def parse_loudnorm_json(stderr: str) -> dict:
    """ffmpeg appends an [out#0/null] footer after the loudnorm JSON; slice the object holding input_i."""
    i = stderr.rfind('"input_i"')
    if i < 0:
        raise ValueError("loudnorm printed no measurement")
    start = stderr.rfind("{", 0, i)
    end = stderr.find("}", i)
    return json.loads(stderr[start:end + 1])


def parse_ebur128(stderr: str) -> tuple[float, float]:
    """(integrated LUFS, true peak dBTP) from an ebur128=peak=true summary."""
    tail = stderr[stderr.rfind("Summary:"):]
    i_val = float(tail.split("I:")[1].split("LUFS")[0])
    tp = float(tail.split("Peak:")[1].split("dBFS")[0]) if "Peak:" in tail else float("nan")
    return i_val, tp


def shake_expr(shakes: list[dict], axis: str = "x") -> str:
    """Damped-sine camera shake offset in pixels at time t (crop x/y expression); 0 outside every window.
    x is a sine at freq, y a cosine at 1.3x freq so the hit reads as a jolt, not a slide."""
    terms = []
    for e in shakes:
        t0, d = float(e["t"]), float(e.get("dur", SHAKE["dur"][0]))
        px, f = float(e.get("px", SHAKE["px"][0])), float(e.get("freq", SHAKE["freq"][0]))
        fn = "sin" if axis == "x" else "cos"
        f = f if axis == "x" else f * 1.3
        terms.append(f"if(between(t,{t0:.4f},{t0 + d:.4f}),{px:.3f}*(1-(t-{t0:.4f})/{d:.4f})*"
                     f"{fn}(2*PI*{f:.3f}*(t-{t0:.4f})),0)")
    return "+".join(terms) if terms else "0"


# --------------------------------------------------------------------------- captions (word-pop pill)

WEAK_TAIL = {"a", "an", "the", "of", "to", "and", "or", "but", "in", "on", "at", "for", "with", "by", "from", "my",
             "your", "his", "her", "its", "our", "their", "is", "was"}
CAPTION_DEFAULTS = {"words_per_group": 4, "max_chars": 26, "y": 0.76, "size": 52, "hold": 0.25}


def validate_captions(cap) -> list[str]:
    if not isinstance(cap, dict):
        return ["captions: must be an object with \"groups\" or \"vo_timings\""]
    errors = []
    if ("groups" in cap) == ("vo_timings" in cap):
        errors.append("captions: give exactly one of \"groups\" (pre-timed) or \"vo_timings\" (audio_elevenlabs.py output)")
    for key, lo, hi in (("words_per_group", 1, 8), ("max_chars", 8, 60)):
        v = cap.get(key, CAPTION_DEFAULTS[key])
        if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
            errors.append(f"captions.{key}: whole number {lo}-{hi}")
    for key, lo, hi in (("y", 0.0, 1.0), ("size", 24, 120), ("hold", 0.0, 2.0)):
        v = cap.get(key, CAPTION_DEFAULTS[key])
        if not _num(v) or not lo <= v <= hi:
            errors.append(f"captions.{key}: number {lo:g}-{hi:g}")
    if "vo_timings" in cap and not isinstance(cap["vo_timings"], str):
        errors.append("captions.vo_timings: path to vo_timings.json")
    if not isinstance(cap.get("offsets", {}), dict) or not all(_num(v) for v in cap.get("offsets", {}).values()):
        errors.append("captions.offsets: {frame_id: timeline seconds}")
    groups = cap.get("groups", [])
    if not isinstance(groups, list):
        return errors + ["captions.groups: must be a list"]
    for i, g in enumerate(groups):
        ws = g.get("words") if isinstance(g, dict) else None
        if not (isinstance(g, dict) and _num(g.get("in")) and _num(g.get("out")) and g["out"] > g["in"]):
            errors.append(f"captions.groups[{i}]: needs numeric \"in\" < \"out\"")
        elif not (isinstance(ws, list) and ws and all(
                isinstance(w, dict) and isinstance(w.get("word"), str) and w["word"].strip()
                and _num(w.get("in")) and _num(w.get("out")) and w["out"] > w["in"] for w in ws)):
            errors.append(f"captions.groups[{i}]: \"words\" must be [{{word, in, out}}] with in < out")
    return errors


def chunk_words(words: list[dict], per: int = 4, max_chars: int = 26) -> list[list[dict]]:
    """Split one spoken line into caption chunks: <= per words and <= max_chars, never ending a chunk on a weak
    word (a, the, of, ...) when it can move to the next chunk instead."""
    chunks: list[list[dict]] = []
    cur: list[dict] = []
    for w in words:
        text = " ".join(x["word"] for x in cur + [w])
        if cur and (len(cur) >= per or len(text) > max_chars):
            carry = []
            if len(cur) > 1 and cur[-1]["word"].lower().strip(".,;:!?\"'’…—-") in WEAK_TAIL:
                carry = [cur.pop()]
            chunks.append(cur)
            cur = carry
        cur.append(w)
    if cur:
        chunks.append(cur)
    return chunks


def _vo_lines(data) -> list[tuple[str, str, list]]:
    """(frame_id, file, words) from audio_elevenlabs.py's vo_timings.json ({frame_id: {file, words: [{text, start,
    end}]}}) or the list form {"lines": [{frame_id, file?, words: [{word, start, end}]}]}."""
    if isinstance(data, dict) and isinstance(data.get("lines"), list):
        return [(str(x["frame_id"]), str(x.get("file", "")), x["words"]) for x in data["lines"]]
    if isinstance(data, dict):
        return [(str(k), str(v.get("file", "")), v["words"]) for k, v in data.items() if isinstance(v, dict)]
    raise ValueError("vo_timings: unknown format")


def caption_groups(tl: dict, base: Path | None) -> list[dict]:
    """Timeline-timed caption groups [{in, out, words: [{word, in, out}]}], sorted."""
    cap = tl["captions"]
    if "groups" in cap:
        groups = [{"in": float(g["in"]), "out": float(g["out"]),
                   "words": [{"word": str(w["word"]), "in": float(w["in"]), "out": float(w["out"])} for w in g["words"]]}
                  for g in cap["groups"]]
        return sorted(groups, key=lambda g: g["in"])
    path = resolve(base or Path.cwd(), cap["vo_timings"])
    lines = _vo_lines(json.loads(path.read_text()))
    vo = (tl.get("audio") or {}).get("vo", []) or []
    offsets = cap.get("offsets", {})
    hold = float(cap.get("hold", CAPTION_DEFAULTS["hold"]))
    per = cap.get("words_per_group", CAPTION_DEFAULTS["words_per_group"])
    max_chars = cap.get("max_chars", CAPTION_DEFAULTS["max_chars"])
    groups = []
    for fid, file, words in lines:
        if fid in offsets:
            t = float(offsets[fid])
        else:
            hit = next((v for v in vo if fid in (v.get("frame_id"), v.get("id"))
                        or Path(str(v.get("file", ""))).stem == fid
                        or (file and Path(str(v.get("file", ""))).name == Path(file).name)), None)
            if hit is None:
                raise ValueError(f'VO line "{fid}" is not placed in audio.vo (add it, or captions.offsets.{fid})')
            t = float(hit["t"])
        ws = [{"word": str(w.get("word", w.get("text", ""))).strip(), "in": t + float(w["start"]),
               "out": t + float(w["end"])} for w in words]
        for chunk in chunk_words([w for w in ws if w["word"]], per, max_chars):
            groups.append({"in": chunk[0]["in"], "out": chunk[-1]["out"] + hold, "words": chunk})
    groups.sort(key=lambda g: g["in"])
    for g, nxt in zip(groups, groups[1:]):
        g["out"] = max(g["words"][-1]["out"], min(g["out"], nxt["in"]))
    return groups


def caption_states(groups: list[dict]) -> list[tuple[tuple[str, ...], int, float, float]]:
    """One (words, active index, t0, t1) per spoken word: the word stays lit until the next one starts."""
    states, last = [], 0.0
    for g in groups:
        words = tuple(w["word"] for w in g["words"])
        for i, w in enumerate(g["words"]):
            t0 = max(g["in"] if i == 0 else w["in"], last)
            t1 = g["words"][i + 1]["in"] if i + 1 < len(g["words"]) else g["out"]
            if t1 - t0 >= 0.01:
                states.append((words, i, t0, t1))
                last = t1
    return states


# --------------------------------------------------------------------------- headless-browser overlays

def find_browser_binary() -> str | None:
    """A Chromium that can screenshot HTML: CHROME_PATH, the repo's .tools/browser, then system Chrome/Edge/Brave."""
    if os.environ.get("CINEMATIC_SHORT_NO_BROWSER") == "1":
        return None
    env = os.environ.get("CHROME_PATH")
    if env and Path(env).is_file():
        return env
    win = sys.platform.startswith("win")
    shell = "chrome-headless-shell.exe" if win else "chrome-headless-shell"
    home = Path.home()
    roots = [Path(__file__).resolve().parents[2], Path.cwd(), home / "projects" / "contentskills",
             home / "contentskills", Path("/workspace/contentskills")]
    cands = [r / ".tools" / "browser" / shell for r in roots]
    cands += [Path(p) for p in (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser")]
    for c in cands:
        if c.is_file() and (win or os.access(c, os.X_OK)):
            return str(c)
    for name in ("chrome-headless-shell", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
                 "chrome", "msedge", "brave-browser"):
        hit = shutil.which(name)
        if hit:
            return hit
    if win:
        for env_name in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
            root = os.environ.get(env_name)
            for rel in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
                if root and (Path(root) / rel).is_file():
                    return str(Path(root) / rel)
    return None


def find_cinzel() -> Path | None:
    rel = Path("library/themes/historical/fonts/files/Cinzel-Variable.ttf")
    for root in (Path(__file__).resolve().parents[2], Path.cwd()):
        if (root / rel).is_file():
            return root / rel
    return None


SERIF = "Georgia,'Times New Roman',serif"


def _page(body: str, css: str) -> str:
    font = find_cinzel()
    face = (f"@font-face{{font-family:'CinzelLocal';src:url('{font.as_uri()}') format('truetype');font-weight:400 900}}"
            if font else "")
    return (f"<!doctype html><html><head><meta charset='utf-8'><style>{face}"
            f"html,body{{margin:0;width:{W}px;height:{H}px;background:transparent;overflow:hidden}}"
            f"*{{font-family:'CinzelLocal','Cinzel','Trajan Pro',{SERIF}}}{css}</style></head><body>{body}</body></html>")


def card_html(card: dict) -> str:
    size = float(card.get("size", 68))
    y = float(card.get("y", 0.5 if card.get("position") == "center" else 0.138)) * H
    shift = "transform:translateY(-50%);" if card.get("position") == "center" else ""
    sub = f"<div class='sub'>{html.escape(str(card['subtext']))}</div>" if card.get("subtext") else ""
    above = card.get("subtext_position") == "above"
    css = (f".card{{position:absolute;left:90px;right:90px;top:{y:.0f}px;{shift}text-align:center}}"
           f".title{{font-weight:700;font-size:{size:.0f}px;line-height:1.12;letter-spacing:.04em;"
           f"color:{card.get('color', '#F4EBD9')};text-shadow:0 3px 12px rgba(0,0,0,.85),0 1px 2px rgba(0,0,0,.95)}}"
           ".rule{width:240px;height:2px;margin:18px auto 14px;background:#C9A25C;box-shadow:0 1px 4px rgba(0,0,0,.6)}"
           f".sub{{font-weight:700;font-size:{size * 0.46:.0f}px;letter-spacing:.14em;color:#C9A25C;"
           "text-shadow:0 2px 8px rgba(0,0,0,.9)}")
    body = (f"<div class='card'>{sub if above else ''}<div class='title'>{html.escape(str(card['text']))}</div>"
            f"<div class='rule'></div>{'' if above else sub}</div>")
    return _page(body, css)


def caption_html(words: tuple[str, ...], active: int, cap: dict) -> str:
    size = float(cap.get("size", CAPTION_DEFAULTS["size"]))
    y = float(cap.get("y", CAPTION_DEFAULTS["y"])) * H
    css = (f".wrap{{position:absolute;left:135px;right:135px;top:{y:.0f}px;transform:translateY(-50%);text-align:center}}"
           ".pill{display:inline-block;padding:16px 34px 18px;border-radius:40px;background:rgba(10,10,14,0.82);"
           f"border:2px solid rgba(201,162,92,0.38);font-weight:700;font-size:{size:.0f}px;line-height:1.2;"
           "letter-spacing:.02em;color:#F4EBD9;box-shadow:0 6px 24px rgba(0,0,0,.35)}.on{color:#FFD26A}")
    spans = " ".join(f"<span class='on'>{html.escape(w)}</span>" if i == active else html.escape(w)
                     for i, w in enumerate(words))
    return _page(f"<div class='wrap'><span class='pill'>{spans}</span></div>", css)


def html_to_png(browser: str, page: str, work: Path) -> Path:
    """Screenshot a 1080x1920 transparent page; cached by content in <work>/overlays."""
    folder = work / "overlays"
    folder.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(page.encode()).hexdigest()[:16]
    png = folder / f"{key}.png"
    if png.is_file() and png.stat().st_size > 0:
        return png
    src = folder / f"{key}.html"
    src.write_text(page, encoding="utf-8")
    profile = Path(tempfile.mkdtemp(prefix="chrome-", dir=folder))
    cmd = [browser, "--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
           "--disable-extensions", "--force-device-scale-factor=1", "--default-background-color=00000000",
           f"--window-size={W},{H}", "--virtual-time-budget=1500", f"--user-data-dir={profile}",
           f"--screenshot={png}", src.resolve().as_uri()]
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        cmd.insert(1, "--no-sandbox")  # Chromium refuses to run as root (Linux boxes) without it
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    if not png.is_file() or png.stat().st_size == 0:
        raise RuntimeError(f"headless browser made no PNG ({browser}):\n{(r.stderr or '')[-800:]}")
    return png


def render_pngs(browser: str, pages: list[str], work: Path) -> list[Path]:
    unique = list(dict.fromkeys(pages))
    with ThreadPoolExecutor(max_workers=3) as pool:  # three Chromes at once: fine on an 8 GB machine
        done = dict(zip(unique, pool.map(lambda pg: html_to_png(browser, pg, work), unique)))
    return [done[pg] for pg in pages]


def caption_track(states: list, pngs: list[Path], total: float, work: Path) -> Path:
    """One concat list: transparent gaps + one PNG per word state. A single ffmpeg input, any caption count."""
    blank = work / "overlays" / "blank.png"
    if not blank.is_file():
        run(["-f", "lavfi", "-i", f"color=c=black@0.0:s={W}x{H},format=rgba", "-frames:v", "1", str(blank)])
    lines, t = ["ffconcat version 1.0"], 0.0

    def add(path: Path, d: float) -> None:
        lines.append("file '" + path.resolve().as_posix().replace("'", "'\\''") + "'")
        lines.append(f"duration {d:.4f}")

    for (_, _, t0, t1), png in zip(states, pngs):
        t0, t1 = max(t0, t), min(t1, total)
        if t1 <= t0:
            continue
        if t0 - t > 0.001:
            add(blank, t0 - t)
        add(png, t1 - t0)
        t = t1
    add(blank, max(total - t, 0.1) + 0.5)
    lines.append(lines[-2])  # concat ignores the last entry's duration
    lst = work / "captions.ffconcat"
    lst.write_text("\n".join(lines) + "\n")
    return lst


# --------------------------------------------------------------------------- ffmpeg helpers

def run(args: list[str], quiet: bool = True) -> subprocess.CompletedProcess:
    cmd = ["ffmpeg", "-hide_banner", "-y", "-nostdin"] + (["-loglevel", "error"] if quiet else []) + args
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {' '.join(cmd[:12])} ...\n{r.stderr[-2000:]}")
    return r


def probe_duration(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def has_filter(name: str) -> bool:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True)
    return any(line.split()[1:2] == [name] for line in r.stdout.splitlines() if line.strip())


def measure(path: Path) -> tuple[float, float]:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", str(path), "-map", "0:a:0",
                        "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    return parse_ebur128(r.stderr)


def esc_text(s: str) -> str:
    return str(s).replace("\\", "\\\\").replace("'", "’").replace(":", "\\:").replace("%", "\\%")


# --------------------------------------------------------------------------- render stages

def render_piece(c: dict, src: Path, out: Path) -> float:
    segs = [(float(x), float(y)) for x, y in c["segments"]] if c.get("segments") else None
    a, b = (0.0, 0.0) if segs else (float(c.get("in", 0.0)), float(c["out"]))
    speed = float(c.get("speed", 1.0))
    dur = (sum(y - x for x, y in segs) if segs else b - a) / speed
    vf = [f"setpts=(PTS-STARTPTS)/{speed}"]
    if c.get("reverse"):  # INHALE rule: smoke INTO a body is generated as an exhale and reversed in the edit
        vf.append("reverse")
    fx, fy = c.get("focus", [0.5, 0.5])  # off-centre punch-in: frame the action, crop away background warps
    crop = f"crop={W}:{H}:x='(iw-{W})*{float(fx):.4f}':y='(ih-{H})*{float(fy):.4f}'"
    z0, z1 = c.get("zoom", [1.0, 1.0])
    if z0 == z1 == 1.0:
        vf.append(f"scale={W}:{H}:force_original_aspect_ratio=increase,{crop}")
    else:  # slow punch-in from z0 to z1 across the piece
        z = f"({z0}+({z1}-{z0})*min(t/{dur:.4f},1))"
        vf.append(f"scale=w='ceil({W}*{z}/2)*2':h='ceil({H}*{z}/2)*2':eval=frame:force_original_aspect_ratio=increase")
        vf.append(crop)
    vf.append(f"fps={FPS},setsar=1,format=yuv420p")
    if c.get("fade_in"):
        vf.append(f"fade=t=in:st=0:d={float(c['fade_in'])}")
    if c.get("fade_out"):
        vf.append(f"fade=t=out:st={max(0.0, dur - float(c['fade_out'])):.4f}:d={float(c['fade_out'])}")
    enc = ["-t", f"{dur:.4f}", "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", "-r", str(FPS), str(out)]
    if segs:  # warp-skip: trim each kept piece, join them, then treat the join as one shot
        n = len(segs)
        graph = f"[0:v]split={n}" + "".join(f"[k{i}]" for i in range(n)) + ";" + ";".join(
            f"[k{i}]trim=start={x:.4f}:end={y:.4f},setpts=PTS-STARTPTS[s{i}]" for i, (x, y) in enumerate(segs))
        graph += ";" + "".join(f"[s{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[cat];[cat]" + ",".join(vf) + "[v]"
        run(["-i", str(src), "-an", "-filter_complex", graph, "-map", "[v]", *enc])  # always strip Flow audio
    else:
        run(["-ss", f"{a:.4f}", "-to", f"{b:.4f}", "-i", str(src), "-an", "-vf", ",".join(vf), *enc])
    return probe_duration(out)


def render_picture(tl: dict, base: Path, work: Path) -> tuple[Path, float, list[dict]]:
    pieces, ledger = [], []
    for i, c in enumerate(tl["clips"]):
        p = work / f"piece_{i:02d}.mp4"
        d = render_piece(c, resolve(base, c["src"]), p)
        pieces.append(p)
        entry = {"shot": c.get("shot", f"#{i + 1}"), "src": c["src"], "on_screen": round(d, 3)}
        entry.update({"segments": c["segments"]} if c.get("segments") else {"in": c.get("in", 0.0), "out": c["out"]})
        ledger.append(entry)
    lst = work / "pieces.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in pieces))
    pic = work / "picture.mp4"
    tail = float(tl.get("black_tail", 0.0))
    vf = ["-vf", f"tpad=stop_mode=add:stop_duration={tail}:color=black"] if tail > 0 else []
    run(["-f", "concat", "-safe", "0", "-i", str(lst), *vf, "-c:v", "libx264", "-crf", "16", "-preset", "veryfast",
         "-r", str(FPS), "-pix_fmt", "yuv420p", str(pic)])
    return pic, probe_duration(pic), ledger


def render_fx(tl: dict, base: Path, pic: Path, work: Path) -> Path:
    cards, pulses = tl.get("cards", []) or [], tl.get("glow", []) or []
    shakes, flashes, cap = tl.get("shake", []) or [], tl.get("flash", []) or [], tl.get("captions")
    if not (cards or pulses or shakes or flashes or cap):
        return pic
    browser = find_browser_binary()
    inputs, chain, label, n_in = ["-i", str(pic)], [], "[0:v]", 1
    if pulses:  # glow pulse: screen-blend a blurred copy, weighted by gaussian pulses, only inside the pulse windows
        sigma = max(float(g.get("sigma", 28)) for g in pulses)
        enable = "+".join(f"between(t,{float(g['t']) - 0.05:.3f},{float(g['t']) + float(g.get('dur', 0.6)) + 0.05:.3f})" for g in pulses)
        k = glow_expr(pulses)
        chain.append(f"{label}split[gA][gB];[gB]gblur=sigma={sigma}[gBb];"
                     f"[gA][gBb]blend=c0_expr='clip(A+(B-A*B/255)*({k}),0,255)':c1_expr='A':c2_expr='A':enable='{enable}'[g]")
        label = "[g]"
    if shakes:  # post-physics impact shake: an oversized copy, crop window jolted by damped sines, only in the windows
        m = int(math.ceil(max(float(e.get("px", SHAKE["px"][0])) for e in shakes)))
        enable = "+".join(f"between(t,{float(e['t']):.4f},{float(e['t']) + float(e.get('dur', SHAKE['dur'][0])):.4f})"
                          for e in shakes)
        chain.append(f"{label}split[sA][sB];[sB]scale={W + 2 * m}:{H + 2 * m},"
                     f"crop={W}:{H}:x='clip({m}+{shake_expr(shakes, 'x')},0,{2 * m})':"
                     f"y='clip({m}+{shake_expr(shakes, 'y')},0,{2 * m})'[sBs];"
                     f"[sA][sBs]overlay=0:0:enable='{enable}'[sh]")
        label = "[sh]"
    for i, e in enumerate(flashes):  # impact flash: a full-frame box for a few frames
        t0, d = float(e["t"]), float(e.get("dur", FLASH["dur"][0]))
        chain.append(f"{label}drawbox=x=0:y=0:w=iw:h=ih:color={flash_color(e.get('color', 'white'))}@"
                     f"{float(e.get('amount', FLASH['amount'][0])):.3f}:t=fill:enable='between(t,{t0:.4f},{t0 + d:.4f})'[fl{i}]")
        label = f"[fl{i}]"
    if browser:  # text cards become SUNBEARER-style transparent PNGs (Cinzel, gold rule), no drawtext needed
        text_cards = [i for i, c in enumerate(cards) if c.get("text") and not c.get("png")]
        pngs = render_pngs(browser, [card_html(cards[i]) for i in text_cards], work)
        cards = [dict(c) for c in cards]
        for i, png in zip(text_cards, pngs):
            cards[i]["png"] = str(png)
    drawtext = None
    for i, card in enumerate(cards):
        a, b, fd = float(card["in"]), float(card["out"]), float(card.get("fade", 0.35))
        if card.get("png"):
            n, n_in = n_in, n_in + 1
            inputs += ["-loop", "1", "-t", f"{b:.3f}", "-i", str(resolve(base, card["png"]))]
            chain.append(f"[{n}:v]format=rgba,scale={W}:{H},fade=t=in:st={a:.3f}:d={fd:.3f}:alpha=1,"
                         f"fade=t=out:st={b - fd:.3f}:d={fd:.3f}:alpha=1[c{i}];"
                         f"{label}[c{i}]overlay=0:0:enable='between(t,{a:.3f},{b:.3f})'[v{i}]")
        else:
            if drawtext is None:
                drawtext = has_filter("drawtext")
            if not drawtext:
                raise RuntimeError(f"cards[{i}] is text, but no headless Chrome/Chromium was found and this ffmpeg has no "
                                   "drawtext filter. Install Chrome or run `npm run setup` (it fetches .tools/browser), set "
                                   "CHROME_PATH, or pre-render the card as a transparent 1080x1920 PNG and use \"png\".")
            size = int(card.get("size", 56))
            font = card.get("font")
            alpha = f"if(lt(t,{a + fd:.3f}),(t-{a:.3f})/{fd:.3f},if(gt(t,{b - fd:.3f}),({b:.3f}-t)/{fd:.3f},1))"
            dt = (f"drawtext=text='{esc_text(card['text'])}':fontsize={size}:fontcolor={card.get('color', '#F4EBD9')}:"
                  f"x=(w-text_w)/2:y=h*{float(card.get('y', 0.138))}:shadowcolor=black@0.85:shadowx=2:shadowy=3:"
                  f"alpha='{alpha}':enable='between(t,{a:.3f},{b:.3f})'")
            if font:
                dt += f":fontfile='{resolve(base, font)}'"
            chain.append(f"{label}{dt}[v{i}]")
        label = f"[v{i}]"
    if cap:
        groups = caption_groups(tl, base)
        if browser:  # word-pop pill: one PNG per spoken word, joined into one transparent track
            states = caption_states(groups)
            pngs = render_pngs(browser, [caption_html(words, k, cap) for words, k, _, _ in states], work)
            track = caption_track(states, pngs, probe_duration(pic), work)
            inputs += ["-f", "concat", "-safe", "0", "-i", str(track)]
            chain.append(f"[{n_in}:v]fps={FPS},format=rgba[capt];{label}[capt]overlay=0:0:eof_action=pass[cap]")
            n_in += 1
        else:
            if drawtext is None:
                drawtext = has_filter("drawtext")
            if not drawtext:
                raise RuntimeError("captions need a headless Chrome/Chromium (or an ffmpeg with drawtext). Install Chrome "
                                   "or run `npm run setup` (it fetches .tools/browser), or set CHROME_PATH.")
            y = float(cap.get("y", CAPTION_DEFAULTS["y"]))
            size = int(cap.get("size", CAPTION_DEFAULTS["size"]))
            font = find_cinzel()
            dts = [f"drawtext=text='{esc_text(' '.join(w['word'] for w in g['words']))}':fontsize={size}:"
                   f"fontcolor=#F4EBD9:x=(w-text_w)/2:y=h*{y}-text_h/2:box=1:boxcolor=0x0A0A0E@0.82:boxborderw=22:"
                   f"enable='between(t,{g['in']:.3f},{g['out']:.3f})'" + (f":fontfile='{font}'" if font else "")
                   for g in groups]  # fallback: whole chunk in ivory, no per-word gold
            chain.append(f"{label}{','.join(dts) or 'null'}[cap]")
        label = "[cap]"
    out = work / "picture_fx.mp4"
    run([*inputs, "-filter_complex", ";".join(chain), "-map", label, "-c:v", "libx264", "-crf", "16",
         "-preset", "veryfast", "-r", str(FPS), "-pix_fmt", "yuv420p", str(out)])
    return out


def render_audio(tl: dict, base: Path, total: float, work: Path) -> Path:
    audio = tl.get("audio") or {}
    vo, sfx, music = audio.get("vo", []) or [], audio.get("sfx", []) or [], audio.get("music")
    silence = audio.get("silence", []) or []
    out = work / "mix.wav"
    inputs = ["-f", "lavfi", "-t", f"{total:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
    chain, n = [], 1

    def place(entry: dict, lbl: str) -> str:
        nonlocal n
        inputs.extend(["-i", str(resolve(base, entry["file"]))])
        ms = int(round(float(entry["t"]) * 1000))
        chain.append(f"[{n}:a]aresample=48000,aformat=channel_layouts=stereo,volume={float(entry.get('gain_db', 0))}dB,"
                     f"adelay={ms}|{ms}[{lbl}]")
        n += 1
        return f"[{lbl}]"

    vo_lbls = [place(v, f"vo{i}") for i, v in enumerate(vo)]
    sfx_lbls = [place(s, f"sx{i}") for i, s in enumerate(sfx)]
    mute = "".join(f",volume=0:enable='between(t,{w[0]:.3f},{w[1]:.3f})'" for w in silence)
    bus = []
    duck = abs(float(music.get("duck_db", 8.0))) if music else 0
    if vo_lbls:
        chain.append(f"{''.join(vo_lbls)}amix=inputs={len(vo_lbls)}:normalize=0,apad,atrim=0:{total:.3f}"
                     + ("[vobus];[vobus]asplit=2[vo][vokey]" if duck else "[vo]"))
        bus.append("[vo]")
    if music:
        t0 = float(music.get("t", 0.0))
        inputs.extend(["-i", str(resolve(base, music["file"]))])
        off, fin, fout = music_offset(music), float(music.get("fade_in", 1.0)), float(music.get("fade_out", 1.5))
        length = max(0.1, total - t0)
        ms = int(round(t0 * 1000))
        m = (f"[{n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim={off:.3f}:{off + length:.3f},asetpts=PTS-STARTPTS,"
             f"volume={float(music.get('gain_db', -18))}dB,afade=t=in:st=0:d={fin},"
             f"afade=t=out:st={max(0.0, length - fout):.3f}:d={fout},adelay={ms}|{ms},apad,atrim=0:{total:.3f}{mute}")
        n += 1
        if vo_lbls and duck > 0:
            ratio = max(2.0, min(20.0, 10 ** (duck / 20) * 2))
            chain.append(f"{m}[mraw];[mraw][vokey]sidechaincompress=threshold=0.03:ratio={ratio:.2f}:attack=20:release=350[mus]")
        else:
            chain.append(f"{m}[mus]")
        bus.append("[mus]")
    if sfx_lbls:
        chain.append(f"{''.join(sfx_lbls)}amix=inputs={len(sfx_lbls)}:normalize=0,apad,atrim=0:{total:.3f}{mute}[sfx]")
        bus.append("[sfx]")
    if not bus:
        run([*inputs, "-c:a", "pcm_s24le", str(out)])
        return out
    chain.append(f"[0:a]{''.join(bus)}amix=inputs={len(bus) + 1}:normalize=0,atrim=0:{total:.3f}[mix]")
    run([*inputs, "-filter_complex", ";".join(chain), "-map", "[mix]", "-ar", "48000", "-c:a", "pcm_s24le", str(out)])
    return out


def loudness_pass(src: Path, dst: Path, loud: dict | None = None, work: Path | None = None) -> dict:
    """The separate audio pass (EMBER lesson): loudnorm two-pass at TP -2, measure, gain to target, alimiter 0.79.
    Video is stream-copied. Returns the final measurement."""
    L = {**DEFAULT_LOUDNESS, **(loud or {})}
    work = work or dst.parent
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", str(src), "-map", "0:a:0", "-af",
                        f"loudnorm=I={L['target']}:TP={L['tp']}:LRA={L['lra']}:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = parse_loudnorm_json(r.stderr)
    if m.get("input_i") in ("-inf", None) or float(m["input_i"]) < -70:
        shutil.copyfile(src, dst)  # silent: nothing to normalise
        return {"lufs": None, "true_peak": None, "note": "silent audio, loudness pass skipped"}
    stage = work / "_loud_stage.wav"
    run(["-i", str(src), "-map", "0:a:0", "-af",
         f"loudnorm=I={L['target']}:TP={L['tp']}:LRA={L['lra']}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
         f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,"
         "aresample=48000", "-c:a", "pcm_s24le", str(stage)])
    i1, _ = measure(stage)
    gain = L["target"] - i1
    final_wav = work / "_loud_final.wav"
    run(["-i", str(stage), "-af", f"volume={gain:.2f}dB,alimiter=limit={L['limit']}:attack=3:release=60:level=0,"
         "aresample=48000", "-c:a", "pcm_s24le", str(final_wav)])
    run(["-i", str(src), "-i", str(final_wav), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
         "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", "-shortest", str(dst)])
    i2, tp2 = measure(dst)
    for f in (stage, final_wav):
        f.unlink(missing_ok=True)  # our own scratch files
    return {"lufs": round(i2, 2), "true_peak": round(tp2, 2), "target": L["target"], "tp_ceiling": L["tp"],
            "within_0_5_lu": abs(i2 - L["target"]) <= 0.5}


def resolve(base: Path, p: str) -> Path:
    q = Path(p)
    return q if q.is_absolute() else (base / q).resolve()


def render(timeline: Path, out_dir: Path, keep: bool = False) -> dict:
    tl = json.loads(timeline.read_text())
    base = timeline.parent
    errors, warns = validate(tl, base)
    if errors:
        raise SystemExit("Timeline errors:\n  " + "\n  ".join(errors))
    out_dir.mkdir(parents=True, exist_ok=True)
    work = out_dir / ".short-work"
    work.mkdir(exist_ok=True)
    pic, total, ledger = render_picture(tl, base, work)
    pic = render_fx(tl, base, pic, work)
    mix = render_audio(tl, base, total, work)
    pre = work / "premaster.mp4"
    run(["-i", str(pic), "-i", str(mix), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
         "-b:a", "256k", "-ar", "48000", "-shortest", str(pre)])
    cut = out_dir / "cut.mp4"
    loud = loudness_pass(pre, cut, tl.get("loudness"), work)
    report = {"title": tl.get("title"), "file": str(cut), "duration": round(probe_duration(cut), 3),
              "size_bytes": cut.stat().st_size, "width": W, "height": H, "fps": FPS, "loudness": loud,
              "clips": ledger, "warnings": warns}
    (out_dir / "cut.report.json").write_text(json.dumps(report, indent=2))
    if not keep:
        shutil.rmtree(work, ignore_errors=True)  # intermediates this run created; the cut and report stay
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("timeline", nargs="?", type=Path)
    ap.add_argument("--out", type=Path, help="output folder (default: <timeline dir>/out)")
    ap.add_argument("--check", action="store_true", help="validate only")
    ap.add_argument("--keep", action="store_true", help="keep intermediates in <out>/.short-work")
    ap.add_argument("--loudness-only", nargs=2, metavar=("IN", "OUT"), type=Path)
    a = ap.parse_args()
    if a.loudness_only:
        print(json.dumps(loudness_pass(*a.loudness_only), indent=2))
        return 0
    if not a.timeline:
        ap.error("timeline.json is required")
    tl = json.loads(a.timeline.read_text())
    errors, warns = validate(tl, a.timeline.parent)
    for w in warns:
        print(f"WARN  {w}")
    for e in errors:
        print(f"FAIL  {e}")
    if a.check or errors:
        print(f"TIMELINE: {'FAIL' if errors else 'PASS'} ({len(errors)} errors, {len(warns)} warnings)")
        return 1 if errors else 0
    rep = render(a.timeline, a.out or a.timeline.parent / "out", keep=a.keep)
    print(json.dumps({k: rep[k] for k in ("file", "duration", "loudness")}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
