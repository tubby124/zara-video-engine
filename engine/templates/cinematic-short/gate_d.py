#!/usr/bin/env python3
# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Gate D for a cinematic short (SHORT-FACTORY step 5): the machine half of the check.

    python3 gate_d.py <cut.mp4> [--shortpack short.json] [--out <dir>]

Writes <dir>/gate-d.json and <dir>/GATE-D.md (default dir: next to the cut) and a contact sheet
(<dir>/contact.jpg, one frame every 0.5s). Exit 1 if a hard check fails.

Hard checks: 1080x1920, 30 fps, 24-60s, loudness -14 LUFS +-0.5, true peak <= -1.0 dBTP.
Soft checks: any still stretch over 1.0s (dead-time rule), audio present.
Human checks (listed in GATE-D.md, never auto-passed): first-time-viewer story review muted then with sound,
hook lands by 2s, the state ledger matches the cut, every reviewer claim frame-verified before a regeneration.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render import measure  # noqa: E402


def probe(path: Path) -> dict:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "stream=codec_type,width,height,r_frame_rate:format=duration", "-of", "json", str(path)],
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def frozen_spans(path: Path, min_s: float = 1.0) -> list[tuple[float, float]]:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", str(path), "-map", "0:v:0",
                        "-vf", f"freezedetect=n=0.003:d={min_s}", "-f", "null", "-"], capture_output=True, text=True)
    starts = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"freeze_end: ([\d.]+)", r.stderr)]
    return [(s, ends[i] if i < len(ends) else float("nan")) for i, s in enumerate(starts)]


def contact_sheet(path: Path, out: Path, duration: float) -> None:
    cols = 8
    rows = max(1, int((duration * 2 + cols - 1) // cols))
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-nostdin", "-i", str(path),
                    "-vf", f"fps=2,scale=180:320,drawbox=0:0:180:320:black@0.4:1,tile={cols}x{rows}",
                    "-frames:v", "1", "-q:v", "4", str(out)], check=True)


def ledger_table(shortpack: dict) -> str:
    shots = shortpack.get("shots", [])
    keys = sorted({k for s in shots for k in (s.get("state") or {})})
    if not keys:
        return "_No state ledger in the shortpack._\n"
    head = "| Shot | " + " | ".join(keys) + " | In the cut? |\n|" + "---|" * (len(keys) + 2) + "\n"
    rows = "".join(f"| {s.get('id')} | " + " | ".join(str((s.get('state') or {}).get(k, '—')) for k in keys) + " | ☐ |\n"
                   for s in shots)
    return head + rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cut", type=Path)
    ap.add_argument("--shortpack", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--report-only", action="store_true", help="always exit 0 (the template build uses this)")
    a = ap.parse_args()
    out = a.out or a.cut.parent
    out.mkdir(parents=True, exist_ok=True)

    info = probe(a.cut)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), {})
    has_audio = any(s["codec_type"] == "audio" for s in info["streams"])
    num, den = (v.get("r_frame_rate") or "0/1").split("/")
    fps = float(num) / float(den or 1)
    dur = float(info["format"]["duration"])
    lufs, tp = measure(a.cut) if has_audio else (float("nan"), float("nan"))
    frozen = frozen_spans(a.cut)
    contact_sheet(a.cut, out / "contact.jpg", dur)

    hard = {
        "1080x1920": (v.get("width"), v.get("height")) == (1080, 1920),
        "30 fps": abs(fps - 30) < 0.01,
        "24-60s": 24.0 <= dur <= 60.0,
        "-14 LUFS +-0.5": has_audio and abs(lufs + 14) <= 0.5,
        "true peak <= -1.0 dBTP": has_audio and tp <= -1.0,
    }
    soft = {"no still stretch over 1.0s": not frozen, "audio present": has_audio}
    result = {"file": str(a.cut), "width": v.get("width"), "height": v.get("height"), "fps": round(fps, 3),
              "duration": round(dur, 3), "lufs": lufs, "true_peak": tp, "frozen_spans_over_1s": frozen,
              "hard": hard, "soft": soft, "machine_pass": all(hard.values())}
    (out / "gate-d.json").write_text(json.dumps(result, indent=2))

    sp = json.loads(a.shortpack.read_text()) if a.shortpack else {}
    tick = lambda ok: "PASS" if ok else "FAIL"  # noqa: E731
    md = [f"# Gate D — {sp.get('series', a.cut.stem)}\n",
          f"File: `{a.cut}` · {dur:.2f}s · {v.get('width')}x{v.get('height')} · {fps:.2f} fps · "
          f"{lufs:.1f} LUFS · {tp:.1f} dBTP\n", "Contact sheet: `contact.jpg` (one frame every 0.5s)\n",
          "## Machine checks\n"]
    md += [f"- {tick(ok)} {name}" for name, ok in hard.items()]
    md += [f"- {'ok' if ok else 'CHECK'} {name}" for name, ok in soft.items()]
    if frozen:
        md.append("\nStill stretches over 1s (trim to the action or justify): " +
                  ", ".join(f"{s:.2f}-{e:.2f}s" for s, e in frozen))
    md += ["\n## Human checks (a stranger must get it — craft scores never override this)\n",
           "- [ ] Muted pass: does the hook land by 2s? Does every beat still make sense with no sound?",
           "- [ ] Sound pass: same questions. Fail the cut if a first-time viewer would not get it.",
           "- [ ] State ledger below matches the CUT (not just the storyboard): objects in hand / gone, visible damage.",
           "- [ ] Every key story moment is on screen as its own start+end shot (no jump to the after-state).",
           "- [ ] Any reviewer claim of a regression or missing beat was frame-verified before a regeneration.",
           "- [ ] One on-screen action = one single-hit SFX.",
           "\n## State ledger (from the shortpack)\n", ledger_table(sp),
           "\nThen send Hasan the cut. That is approval #2. Nothing is posted or scheduled from here.\n"]
    (out / "GATE-D.md").write_text("\n".join(md))
    print(json.dumps({"machine_pass": result["machine_pass"], "hard": hard, "soft": soft}, indent=2))
    return 0 if result["machine_pass"] or a.report_only else 1


if __name__ == "__main__":
    sys.exit(main())
