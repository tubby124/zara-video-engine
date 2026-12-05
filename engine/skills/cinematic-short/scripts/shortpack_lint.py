#!/usr/bin/env python3
# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Lint a cinematic-short plan (short.json) against SHORT-FACTORY before any credit is spent.

    python3 shortpack_lint.py short.json [--stage plan|shots|edit|publish] [--strict]

Stages (each includes the ones before it):
  plan     pitches, separate reviewer, storyboard, shot list, prompts (default)
  shots    + storyboard approval recorded (no Flow before approval #1)
  edit     + script approval recorded (no voices or render before Hasan sees the full script)
  publish  + cut approval and exact caption approval recorded (approval #2; nothing is posted from here)

Exit 0 on PASS (warnings allowed unless --strict), 1 on FAIL.
"engine_profile": "fire" (Fire Short Engine: KARMA + INHALE + PUFF + SUNBEARER v2) turns the story, start-only and
key_moment WARNs into FAILs and requires a rule_card and Gate A (review.paper_cut_12yo) from --stage shots.
Prompt rules are ported from the Video Director plugin's shotpack_lint.py (Pipeline v2 / golden standard,
tubby124/video-director 0.4.x) and extended with the EMBER/LANTERN lessons. Stdlib only.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SILENT_SUFFIX = "Silent, no speech, no audio."
ENGINE = "Omni 1.2 Flash"
MAX_REGENERATIONS = 2
STAGES = ["plan", "shots", "edit", "publish"]

# --- golden-standard prompt rules (from video-director shotpack_lint.py) ---------------------------------
BANNED_SOFT = [
    ("slightly", r"\bslightly\b"), ("a fraction", r"\ba\s+fraction\b"), ("gently", r"\bgently\b"),
    ("a few millimetres", r"\ba\s+few\s+milli(?:metres|meters)\b"), ("hold the camera", r"\bhold\s+the\s+camera\b"),
    ("steady", r"\bsteady\b"), ("last few inches", r"\blast\s+few\s+inches\b"),
]
CAMERA_MOVE_RE = re.compile(
    r"\b(?:push(?:es|ing)?[- ]in|pull(?:s|ing)?[- ]?back|doll(?:y|ies|ying)|orbit(?:s|ing)?|arc(?:s|ing)?|"
    r"crane(?:s|d|ing)?|tilt(?:s|ed|ing)?|pan(?:s|ned|ning)?|rack[- ]focus|truck(?:s|ed|ing)?|"
    r"pedestal(?:s|ed|ing)?|punch[- ]in|zoom(?:s|ed|ing)?)\b", re.I)
SEQUENCING_RE = re.compile(r"(?:,\s*then\b|\band\s+then\b|\bthen\b|\bafter\s+that\b|\bafterwards\b|\bfinally\b)", re.I)
APPROVAL_TEXT = [
    ("approved", r"\bapproved\b"), ("needs hasan", r"\bneeds\s+hasan\b"), ("hasan's go", r"\bhasan['’]?s\s+go\b"),
    ("hold", r"\bhold\b"), ("draft only", r"\bdraft\s+only\b"), ("do not render", r"\bdo\s+not\s+render\b"),
]
# --- pre-Flow risk screen (video-kit/prompt_risk_screen.py, THE BASE retro): policy / audio-step triggers --------
RISK_WORDS = [
    ("brink/fall", r"\b(edge|brink|lip of|plung\w*|leans? (out|over)|dangl\w*|void|abyss|jump(s|ing)? off)\b"),
    ("audio-trigger", r"\b(grief|explod\w*|slamm\w*|chest heaving|scream\w*|sob\w*)\b"),
]
MOUTH_ALARM_RE = re.compile(r"\b(alarm\w*|shock\w*|gasp\w*|scream\w*|shout\w*)\b", re.I)
# --- Fire Short Engine (KARMA / INHALE / PUFF / SUNBEARER v2) ----------------------------------------------
ENGINE_PROFILES = ("fire",)
HUMAN_HERO_RE = re.compile(r"\b(man|woman|boy|girl|farmer|father|mother|worker|employee|guy|lady)\b", re.I)
MYTHIC_RE = re.compile(r"\b(colossus|titan|golem|statue|spirit|god|faceless|mouthless|iron|obsidian|stone|clay|wooden|"
                       r"paper|clockwork|shadow|lantern|creature|fish|crab|bird|fox)\b", re.I)
FORWARD_INHALE_RE = re.compile(r"\b(inhal\w*|suck(?:s|ed|ing)?\s+in\b|draw(?:s|n|ing)?\s+into)", re.I)
MAX_KEY_MOMENTS = 3


class Report:
    def __init__(self) -> None:
        self.fails: list[str] = []
        self.warns: list[str] = []

    def fail(self, where: str, msg: str) -> None:
        self.fails.append(f"FAIL  {where}: {msg}")

    def warn(self, where: str, msg: str) -> None:
        self.warns.append(f"WARN  {where}: {msg}")


def words(s: str | None) -> int:
    return len(re.findall(r"[A-Za-z0-9’']+", s or ""))


def _approval_ok(a) -> bool:
    return isinstance(a, dict) and all(str(a.get(k, "")).strip() for k in ("by", "at", "ref"))


def check_prompt(r: Report, where: str, prompt, shot: dict, props: dict, crowd: bool) -> None:
    if not isinstance(prompt, str) or not prompt.strip():
        r.fail(where, "missing prompt")
        return
    p = prompt.strip()
    if not p.endswith(SILENT_SUFFIX):
        r.fail(where, f'must end with "{SILENT_SUFFIX}"')
    if not CAMERA_MOVE_RE.search(p):
        r.fail(where, "no real camera move (push in, pull back, orbit, crane, tilt, pan, rack focus, dolly, …)")
    for name, rx in BANNED_SOFT:
        if re.search(rx, p, re.I):
            r.fail(where, f'banned soft wording "{name}" (one clear body action that reads at phone width)')
    for name, rx in APPROVAL_TEXT:
        if re.search(rx, p, re.I):
            r.fail(where, f'approval/HOLD text "{name}" inside a prompt (approvals live in "approvals" only)')
    if len(SEQUENCING_RE.findall(p)) >= 2:
        r.fail(where, "two or more sequencing steps (then / after that / finally): one moment per shot")
    for name, rx in RISK_WORDS:
        m = re.search(rx, p, re.I)
        if m:
            r.warn(where, f'Flow risk word "{m.group(0)}" ({name}); rewrite before spending credits')
    if shot.get("faceless") and MOUTH_ALARM_RE.search(p):
        r.warn(where, "alarm/shock wording on a faceless character: Flow adds mouths; crop to the body instead (EMBER)")
    # exact-material wording: every prop in the shot must carry its locked phrase, verbatim ("flat paper ribbon")
    for name in shot.get("props", []) or []:
        mat = (props.get(name) or {}).get("material")
        if mat and mat.lower() not in p.lower():
            r.fail(where, f'prop "{name}" needs its exact material wording "{mat}" in every prompt (LANTERN)')
    if crowd and not re.search(r"\bno\s+markings\b", p, re.I):
        r.fail(where, 'crowd shot: add "no markings on the other <figures>" or background figures grow face-smudges (LANTERN)')


def lint(doc: dict, stage: str = "plan") -> Report:
    r = Report()
    level = STAGES.index(stage)
    profile = doc.get("engine_profile")
    fire = profile == "fire"
    if profile is not None and profile not in ENGINE_PROFILES:
        r.fail("engine_profile", f'unknown profile {profile!r}; use "fire" or leave it out')

    def strict(where: str, msg: str) -> None:  # FAIL under the fire profile, WARN on legacy plans
        (r.fail if fire else r.warn)(where, msg)

    # ---------- Step 1: three pitches, silent-test beat sheets, separate reviewer --------------------------
    pitches = doc.get("pitches") or []
    if len(pitches) != 3:
        r.fail("pitches", f"need exactly 3 premises, found {len(pitches)}")
    ids = set()
    for i, p in enumerate(pitches):
        w = f"pitches[{p.get('id', i)}]"
        ids.add(p.get("id"))
        if not str(p.get("hook_2s", "")).strip():
            r.fail(w, "missing hook_2s: a live story event a stranger reads with the sound off")
        beats = p.get("beats") or []
        if len(beats) < 3:
            r.fail(w, "beat sheet needs at least 3 beats")
        for j, b in enumerate(beats):
            if not re.search(r"\bbecause\b", str(b), re.I):
                r.fail(f"{w}.beats[{j}]", 'silent-test beat must read "because X, Y happens"')
        if not str(p.get("why_not_stop", "")).strip():
            r.fail(w, 'missing why_not_stop: why can\'t the hero just let go or walk away?')
        f = p.get("formula") or {}
        for k in ("hero", "stoic_idea", "key_image"):
            if not str(f.get(k, "")).strip():
                r.warn(w, f"KARMA Part 1 formula: formula.{k} is empty")
        hero = str(f.get("hero", ""))
        if HUMAN_HERO_RE.search(hero) and not MYTHIC_RE.search(hero):
            strict(f"{w}.formula.hero", "everyday realistic human hero risks ~40% mouth/face morphs (KARMA/LOAD-BEARING "
                                        "rule); use mythic/faceless or non-human lead")
    review = doc.get("review") or {}
    writer, reviewer = str(review.get("writer", "")).strip(), str(review.get("reviewer", "")).strip()
    if not reviewer:
        r.fail("review", "a separate reviewer must judge the pitches")
    elif reviewer.lower() == writer.lower():
        r.fail("review", "reviewer must not be the writer")
    picked = doc.get("picked")
    verdicts = review.get("verdicts") or {}
    if picked not in ids:
        r.fail("picked", f'"{picked}" is not one of the pitch ids')
    elif str(verdicts.get(picked, "")).lower() != "pass":
        r.fail("picked", f'the reviewer did not pass "{picked}" (verdicts.{picked} = {verdicts.get(picked)!r})')

    # ---------- Gate A: the paper cut read by a 12-year-old, before any credit is spent ----------------------
    gate_a = review.get("paper_cut_12yo")
    if gate_a is None:
        if fire and level >= STAGES.index("shots"):
            r.fail("review.paper_cut_12yo", "Gate A missing: a separate reviewer reads the paper cut as a 12-year-old "
                                            "before any Flow credit (fire profile)")
    elif not isinstance(gate_a, dict):
        r.fail("review.paper_cut_12yo", "must be an object {reviewer, one_sentence_retell, metaphor_leap, verdict}")
    else:
        w = "review.paper_cut_12yo"
        g_rev = str(gate_a.get("reviewer", "")).strip()
        if not g_rev:
            r.fail(w, "needs a reviewer")
        elif g_rev.lower() == writer.lower():
            r.fail(w, "reviewer must not be the writer")
        if not str(gate_a.get("one_sentence_retell", "")).strip():
            r.fail(w, "needs one_sentence_retell: the story back in one sentence, in a 12-year-old's words")
        if gate_a.get("metaphor_leap") is not False:
            r.fail(w, "metaphor_leap must be false: a symbol that turns into a different idea mid-story (Borrowed "
                      "Gold: gold -> job title) loses a first-time viewer; fix the paper cut first")
        if str(gate_a.get("verdict", "")).lower() != "pass":
            r.fail(w, f'verdict must be "pass" (got {gate_a.get("verdict")!r})')

    # ---------- Step 2: storyboard -------------------------------------------------------------------------
    sb = doc.get("storyboard") or {}
    runtime = sb.get("runtime")
    if not isinstance(runtime, (int, float)) or isinstance(runtime, bool) or not 24 <= runtime <= 60:
        r.fail("storyboard.runtime", "must be 24-60 seconds (sweet spot 25-35s)")
        runtime = 40
    elif runtime > 45:
        r.warn("storyboard.runtime", f"{runtime}s; KARMA/INHALE/PUFF land at 25-35s, tighten if the story allows")
    frames = sb.get("frames") or []
    if not 6 <= len(frames) <= 10:
        r.fail("storyboard.frames", f"need 6-10 frames, found {len(frames)}")
    if "rule_card" in sb:
        n = words(sb.get("rule_card")) if isinstance(sb.get("rule_card"), str) else 0
        if n == 0:
            r.fail("storyboard.rule_card", "empty: the literal world rule, top band at 0.25s")
        elif n > 7:
            r.fail("storyboard.rule_card", f"{n} words; the world-rule card stays <= 7 words")
    elif fire:
        r.fail("storyboard.rule_card", "fire profile needs a rule_card: the literal world rule (<= 7 words), top band at 0.25s")
    elif profile is not None:
        r.warn("storyboard.rule_card", "no rule_card: state the world rule in <= 7 words at 0.25s")
    if doc.get("audio_plan") is None and any((fr.get("line") or "").strip() for fr in frames):
        r.warn("audio_plan", "add voices and cues to generate audio for the spoken lines")
    total_words = 0
    for i, fr in enumerate(frames):
        w = f"storyboard.frames[{fr.get('id', i)}]"
        for k in ("action", "muted_read"):
            if not str(fr.get(k, "")).strip():
                r.fail(w, f'missing "{k}"')
        n = words(fr.get("line"))
        total_words += n
        if n > 8:
            r.fail(w, f"line is {n} words; keep lines <= 8 words")
        if fr.get("line") and not fr.get("no_lipsync"):
            r.warn(w, "line has no no_lipsync placement (natural mouth motion, close-up, or face/back hidden)")
    cap = round(runtime * 1.2)
    if total_words > cap:
        r.fail("storyboard", f"{total_words} words of dialogue; max ~{cap} for {runtime}s (1.0-1.2 words/s)")
    if total_words and not sb.get("silent_stretch"):
        r.warn("storyboard", "no silent_stretch: leave one multi-second stretch with no lines")

    # ---------- Step 3: shots ------------------------------------------------------------------------------
    cont = doc.get("continuity") or {}
    props = {p.get("name"): p for p in cont.get("props", []) or [] if isinstance(p, dict)}
    for name, p in props.items():
        if not str(p.get("material", "")).strip():
            r.warn(f"continuity.props[{name}]", 'no "material" phrase; lock the exact shape/material wording')
    shots = doc.get("shots") or []
    if not shots:
        r.fail("shots", "no shots")
    budget = round(runtime / 4) + 1
    if len(shots) > budget + 2:
        r.warn("shots", f"{len(shots)} shots for {runtime}s; budget is about {budget} (~10 per 40s, 3.5-5s each)")
    shot_ids = [s.get("id") for s in shots]
    if len(set(shot_ids)) != len(shot_ids):
        r.fail("shots", "shot ids must be unique")
    ledger_keys = None
    hardest = doc.get("hardest_shot")
    key_count = sum(1 for s in shots if s.get("key_moment"))
    if key_count > MAX_KEY_MOMENTS:
        strict("shots", f"{key_count} key_moment shots: cap key_moment start+end shots at 1-3 per short so momentum "
                        "stays unchained")
    for s in shots:
        w = f"shots[{s.get('id')}]"
        if s.get("engine", ENGINE) != ENGINE:
            r.fail(w, f"engine must be {ENGINE} (never Veo)")
        if s.get("aspect", "9:16") != "9:16":
            r.fail(w, "aspect must be 9:16")
        dur = s.get("duration_s", 4)
        if not isinstance(dur, (int, float)) or isinstance(dur, bool) or not 0 < dur <= 10:
            r.fail(w, "duration_s must be a number in (0, 10] seconds")
        elif dur >= 8:
            r.warn(w, "8s clips drift/float and cost 2x; prefer 4s clips trimmed to 2.5-3.5s")
        takes = s.get("takes", 2)
        anchor = bool(s.get("key_moment")) or s.get("id") == hardest
        if takes not in (1, 2) or isinstance(takes, bool):
            r.warn(w, "takes must be 1 or 2 (SHORT-FACTORY: two per submit, one for a plain 4s link shot)")
        elif anchor and takes < 2:
            r.warn(w, "the hardest shot and key_moment shots get two takes")
        if not s.get("key_moment") and str(s.get("end_still", "")).strip():
            strict(w, "non-key_moment shot has end_still: two-frame interpolation causes pose-holding/morphing; use 4s "
                      "start-only unless an irreversible prop state change occurs")
        prompt_text = s.get("prompt") if isinstance(s.get("prompt"), str) else ""
        if s.get("inward_motion"):
            if s.get("edit_reverse") is not True:
                r.fail(w, "inward_motion: generate the OUTWARD move (exhale/release) from the end-state still and set "
                          "edit_reverse: true (INHALE)")
            elif FORWARD_INHALE_RE.search(prompt_text):
                r.fail(w, "inward_motion with edit_reverse: the prompt must describe the outward move, not "
                          f'"{FORWARD_INHALE_RE.search(prompt_text).group(0)}" (it plays reversed)')
        if s.get("impact_beat") and s.get("cut_before_impact") is not True:
            r.fail(w, "impact_beat: set cut_before_impact: true (cut 2 frames before contact, then post shake/flash + "
                      "one single-hit SFX; INHALE/PUFF)")
        if s.get("climb_or_grip") and s.get("baked_contact") is not True:
            r.fail(w, "climb_or_grip: set baked_contact: true (bake the grip/planted boot into frame 0, or hide limb-bar "
                      "crossings waist-up; THE BASE/THE GLITCH)")
        regen = s.get("regenerations", 0)
        if not isinstance(regen, int) or regen < 0:
            r.fail(w, "regenerations must be a whole number >= 0")
        elif regen > MAX_REGENERATIONS:
            r.fail(w, f"{regen} regenerations; max {MAX_REGENERATIONS} per shot, then save it in the edit or ask Hasan")
        if not str(s.get("start_still", "")).strip():
            r.fail(w, "missing start_still")
        if s.get("key_moment"):
            end = str(s.get("end_still", "")).strip()
            if not end:
                r.fail(w, "key story moment needs its own start+end stills (EMBER/LANTERN: never jump to the after-state)")
            elif end == str(s.get("start_still", "")).strip():
                r.fail(w, "end_still must differ from start_still")
            for name in s.get("props", []) or []:
                if name not in (s.get("props_in_both_stills") or []):
                    r.warn(w, f'prop "{name}" should be IN FRAME in both stills for the state change to perform')
        guards = s.get("guards") or []
        if len(guards) > 5:
            r.fail(w, f"{len(guards)} guards; max 5 targeted guards")
        state = s.get("state")
        if not isinstance(state, dict) or not state:
            r.fail(w, "missing state ledger entry (object state + visible body change)")
        else:
            keys = set(state)
            if ledger_keys is None:
                ledger_keys = keys
            elif keys != ledger_keys:
                r.warn(w, f"state ledger keys {sorted(keys)} differ from the first shot's {sorted(ledger_keys)}")
        for k in ("camera_move", "body_action"):
            if not str(s.get(k, "")).strip():
                r.fail(w, f'missing "{k}"')
        check_prompt(r, f"{w}.prompt", s.get("prompt"), s, props, bool(s.get("crowd")))
        for k, v in (s.get("retakes") or {}).items():
            check_prompt(r, f"{w}.retakes.{k}", v, s, props, bool(s.get("crowd")))
    order = doc.get("generation_order") or []
    if hardest not in shot_ids:
        r.fail("hardest_shot", "name the hardest shot (the hook or the gag); it is generated first")
    elif not order or order[0] != hardest:
        r.fail("generation_order", f'must start with the hardest shot "{hardest}" and stop for Hasan to see that take')
    if set(order) - set(shot_ids):
        r.fail("generation_order", f"unknown shot ids {sorted(set(order) - set(shot_ids))}")
    if order and len(order) != len(set(order)):
        r.fail("generation_order", "a shot appears twice")

    # ---------- approvals by stage -------------------------------------------------------------------------
    ap = doc.get("approvals") or {}
    need = [("storyboard", "shots", "approval #1: storyboard yes before any Flow, voices or edit"),
            ("script", "edit", "Hasan must see and approve the full script before any voice or render"),
            ("cut", "publish", "approval #2: Hasan watches the cut"),
            ("caption", "publish", "the exact caption wording must be approved before anything is scheduled")]
    for key, from_stage, why in need:
        if level >= STAGES.index(from_stage) and not _approval_ok(ap.get(key)):
            r.fail(f"approvals.{key}", f"missing {{by, at, ref}} — {why}")
        elif ap.get(key) is not None and not _approval_ok(ap.get(key)):
            r.fail(f"approvals.{key}", "must be null or {by, at, ref}")
    if _approval_ok(ap.get("caption")) and not str(doc.get("caption", "")).strip():
        r.fail("caption", "caption approval recorded but no exact caption text stored")
    return r


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("file", type=Path)
    a.add_argument("--stage", choices=STAGES, default="plan")
    a.add_argument("--strict", action="store_true", help="warnings fail too")
    args = a.parse_args()
    try:
        doc = json.loads(args.file.read_text())
    except (OSError, json.JSONDecodeError) as e:
        print(f"FAIL  {args.file}: {e}")
        return 1
    r = lint(doc, args.stage)
    for line in r.fails + r.warns:
        print(line)
    ok = not r.fails and not (args.strict and r.warns)
    print(f"SHORTPACK ({args.stage}): {'PASS' if ok else 'FAIL'} — {len(r.fails)} fail, {len(r.warns)} warn")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
