#!/usr/bin/env python3
"""Preflight linter for Pipeline v2 SHOTPACK manifests (stdlib Python only).

Usage:
    python3 shotpack_lint.py path/to/shotpack.json [--strict] [--allow-unapproved]
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import json
from pathlib import Path
import re
import sys
from typing import Any

VALID_SOURCE_LENS = {4, 5, 8}
SILENT_SUFFIX = "Silent, no speech, no audio."

KNOWN_RISK_TAGS = {
    "mouth-open",
    "mouth-speak",
    "mouth-close",
    "teeth-count",
    "multi-face",
    "back-of-head",
    "relief",
    "end-push",
    "frozen-element",
    "digits",
    "text-band",
}

END_STATE_REQUIRED_TAGS = {"mouth-close", "teeth-count"}

RETAKE_REQUIRED_TAGS = {
    "mouth-open",
    "mouth-speak",
    "mouth-close",
    "teeth-count",
    "multi-face",
    "back-of-head",
    "relief",
    "end-push",
}

BANNED_SOFT_VERBS: list[tuple[str, re.Pattern[str]]] = [
    ("slightly", re.compile(r"\bslightly\b", re.IGNORECASE)),
    ("a fraction", re.compile(r"\ba\s+fraction\b", re.IGNORECASE)),
    ("gently", re.compile(r"\bgently\b", re.IGNORECASE)),
    ("a few millimetres/millimeters", re.compile(r"\ba\s+few\s+milli(?:metres|meters)\b", re.IGNORECASE)),
    ("hold the camera", re.compile(r"\bhold\s+the\s+camera\b", re.IGNORECASE)),
    ("steady", re.compile(r"\bsteady\b", re.IGNORECASE)),
    ("last few inches", re.compile(r"\blast\s+few\s+inches\b", re.IGNORECASE)),
]

CAMERA_MOVE_RE = re.compile(
    r"\b(?:"
    r"push(?:es|ing)?[- ]in|"
    r"pull(?:s|ing)?[- ]?back|"
    r"doll(?:y|ies|ying)|"
    r"orbit(?:s|ing)?|"
    r"arc(?:s|ing)?|"
    r"crane(?:s|d|ing)?|"
    r"tilt(?:s|ed|ing)?|"
    r"pan(?:s|ned|ning)?|"
    r"rack[- ]focus|"
    r"truck(?:s|ed|ing)?|"
    r"pedestal(?:s|ed|ing)?|"
    r"punch[- ]in|"
    r"zoom(?:s|ed|ing)?"
    r")\b",
    re.IGNORECASE,
)

SEQUENCING_MARKER_RE = re.compile(
    r"(?:,\s*then\b|\band\s+then\b|\bthen\b|\bafter\s+that\b|\bafterwards\b|\bfinally\b)",
    re.IGNORECASE,
)

APPROVAL_TEXT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("approved", re.compile(r"\bapproved\b", re.IGNORECASE)),
    ("needs hasan", re.compile(r"\bneeds\s+hasan\b", re.IGNORECASE)),
    ("hasan's go", re.compile(r"\bhasan['\u2019]?s\s+go\b", re.IGNORECASE)),
    ("hold", re.compile(r"\bhold\b", re.IGNORECASE)),
    ("draft only", re.compile(r"\bdraft\s+only\b", re.IGNORECASE)),
    ("do not render", re.compile(r"\bdo\s+not\s+render\b", re.IGNORECASE)),
]

MOUTH_CORE_GUARDS: list[tuple[str, re.Pattern[str]]] = [
    (
        "lips part no wider than the start frame",
        re.compile(r"lips\s+part\s+no\s+wider\s+than\s+the\s+start\s+frame", re.IGNORECASE),
    ),
    ("lower teeth stay hidden", re.compile(r"lower\s+teeth\s+stay\s+hidden", re.IGNORECASE)),
    ("mouth stays dark", re.compile(r"mouth\s+stays\s+dark", re.IGNORECASE)),
    ("no new teeth", re.compile(r"no\s+new\s+teeth", re.IGNORECASE)),
]

RISK_PROMPT_GUARDS: dict[str, list[tuple[str, re.Pattern[str]]]] = {
    "mouth-open": MOUTH_CORE_GUARDS,
    "mouth-speak": MOUTH_CORE_GUARDS,
    "mouth-close": [
        (
            "lips pressed fully together",
            re.compile(
                r"(?:lips\s+pressed\s+fully\s+together|lips\s+fully\s+close|lips\s+close\s+fully)",
                re.IGNORECASE,
            ),
        ),
        ("clock time (by <t>s)", re.compile(r"\bby\s+\d+(?:\.\d+)?\s*(?:s|sec|secs|seconds?)\b", re.IGNORECASE)),
        ("never reopen", re.compile(r"never\s+reopen", re.IGNORECASE)),
    ],
    "teeth-count": [
        (
            "exactly one visible tooth",
            re.compile(r"\bexactly\s+(?:one|two|three|\d+)\s+visible\s+(?:tooth|teeth)\b", re.IGNORECASE),
        ),
        ("never lengthens", re.compile(r"never\s+lengthens", re.IGNORECASE)),
        ("never splits", re.compile(r"never\s+splits", re.IGNORECASE)),
        ("no new teeth", re.compile(r"no\s+new\s+teeth", re.IGNORECASE)),
    ],
    "multi-face": [
        ("lips sealed", re.compile(r"lips\s+sealed", re.IGNORECASE)),
    ],
    "back-of-head": [
        ("rear of the head", re.compile(r"(?:rear|back)\s+of\s+the\s+head", re.IGNORECASE)),
        ("never turns", re.compile(r"\bnever\s+turns?\b", re.IGNORECASE)),
    ],
    "relief": [
        ("carved into", re.compile(r"carved\s+into", re.IGNORECASE)),
        ("never rises out", re.compile(r"never\s+rises?\s+out", re.IGNORECASE)),
    ],
    "end-push": [
        ("leaves frame", re.compile(r"\bleaves?\s+frame\b", re.IGNORECASE)),
    ],
}

SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")
TEXT_BAND_RE = re.compile(r"(?:10\s*[-\u2013]\s*20%|top\s+band|text\s+band|y\s*10)", re.IGNORECASE)


@dataclass
class Finding:
    level: str  # "FAIL", "WARN", "NOTE"
    scope: str
    message: str


@dataclass
class LintResult:
    findings: list[Finding] = field(default_factory=list)
    strict: bool = False

    def fail(self, scope: str, message: str) -> None:
        self.findings.append(Finding("FAIL", scope, message))

    def warn(self, scope: str, message: str) -> None:
        self.findings.append(Finding("WARN", scope, message))

    def note(self, scope: str, message: str) -> None:
        self.findings.append(Finding("NOTE", scope, message))

    @property
    def fails(self) -> list[Finding]:
        return [f for f in self.findings if f.level == "FAIL"]

    @property
    def warns(self) -> list[Finding]:
        return [f for f in self.findings if f.level == "WARN"]

    @property
    def notes(self) -> list[Finding]:
        return [f for f in self.findings if f.level == "NOTE"]

    @property
    def passed(self) -> bool:
        if self.fails:
            return False
        if self.strict and self.warns:
            return False
        return True


def _is_non_empty_str(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def load_shotpack(path: Path) -> dict[str, Any]:
    """Load a shotpack.json (canonical) or shotpack.yaml (if PyYAML is installed)."""
    raw = path.read_text(encoding="utf-8")
    suffix = path.suffix.lower()
    if suffix in {".yaml", ".yml"}:
        try:
            import yaml  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "PyYAML is not installed; use canonical shotpack.json in stdlib-only environments."
            ) from exc
        data = yaml.safe_load(raw)
    else:
        data = json.loads(raw)

    if not isinstance(data, dict):
        raise ValueError("Shotpack root must be a JSON/YAML object.")
    return data


def _lint_prompt_text(
    text: Any,
    scope: str,
    risk_tags: list[str],
    result: LintResult,
) -> None:
    if not _is_non_empty_str(text):
        result.fail(scope, "prompt text is missing or empty")
        return

    prompt = text.strip()

    # 1. Approval / HOLD text banned in prompts
    for label, pattern in APPROVAL_TEXT_PATTERNS:
        if pattern.search(prompt):
            result.fail(
                scope,
                f"prompt contains approval/HOLD text '{label}' (approvals belong only in the approvals block)",
            )

    # 2. Banned soft verbs
    for label, pattern in BANNED_SOFT_VERBS:
        if pattern.search(prompt):
            result.fail(
                scope,
                f"prompt contains banned soft-move wording '{label}' (use a clear camera move and visible body action)",
            )

    # 3. Recognized camera move
    if not CAMERA_MOVE_RE.search(prompt):
        result.fail(
            scope,
            "prompt missing a recognized camera move (push in, pull back, pullback, dolly, orbit, arc, crane, tilt, pan, rack focus, truck, pedestal, punch-in, zoom)",
        )

    # 4. Multi-action sequencing markers
    seq_matches = SEQUENCING_MARKER_RE.findall(prompt)
    if len(seq_matches) >= 2:
        result.fail(
            scope,
            f"multi-action chain detected ({len(seq_matches)} sequencing markers: {seq_matches}); keep one moment per clip",
        )
    elif len(seq_matches) == 1:
        result.warn(
            scope,
            f"single sequencing marker ({seq_matches[0]!r}); verify the shot is one continuous moment, not two beats",
        )

    # 5. Required silent ending
    if not prompt.endswith(SILENT_SUFFIX):
        result.fail(scope, f'prompt must end with exact suffix "{SILENT_SUFFIX}"')

    # 6. Risk-tag required guard phrases
    for tag in risk_tags:
        guard_rules = RISK_PROMPT_GUARDS.get(tag, [])
        for phrase_label, pattern in guard_rules:
            if not pattern.search(prompt):
                result.fail(scope, f"risk tag '{tag}' missing required guard phrase: \"{phrase_label}\"")


def _lint_approvals(data: dict[str, Any], allow_unapproved: bool, result: LintResult) -> None:
    approvals = data.get("approvals")
    scope = "APPROVALS"
    if not isinstance(approvals, dict):
        msg = "missing approvals block (story_animatic_cap required before production)"
        if allow_unapproved:
            result.warn(scope, msg)
        else:
            result.fail(scope, msg)
        return

    gate1 = approvals.get("story_animatic_cap")
    if not isinstance(gate1, dict):
        msg = "missing approvals.story_animatic_cap (Gate 1 approval required before production)"
        if allow_unapproved:
            result.warn(scope, msg)
        else:
            result.fail(scope, msg)
        return

    missing = [k for k in ("by", "at", "ref") if not _is_non_empty_str(gate1.get(k))]
    if missing:
        msg = f"approvals.story_animatic_cap missing fields: {', '.join(missing)}"
        if allow_unapproved:
            result.warn(scope, msg)
        else:
            result.fail(scope, msg)


def _lint_story(data: dict[str, Any], shots: list[Any], result: LintResult) -> float | None:
    story = data.get("story")
    scope = "STORY"
    if not isinstance(story, dict):
        result.fail(scope, "missing story block")
        return None

    if not _is_non_empty_str(story.get("logline")):
        result.fail(scope, "missing story.logline")

    # Runtime
    runtime = story.get("runtime")
    if not _is_number(runtime) or runtime <= 0:
        result.fail(scope, "story.runtime must be a positive number (seconds)")
        runtime_val: float | None = None
    else:
        runtime_val = float(runtime)

    # Rule card or rule VO
    rule_card = story.get("rule_card")
    rule_vo = story.get("rule_vo")
    if rule_card is not None:
        if not isinstance(rule_card, dict):
            result.fail(scope, "story.rule_card must be an object with {text, in, out}")
        else:
            rc_text = rule_card.get("text")
            if not _is_non_empty_str(rc_text):
                result.fail(scope, "story.rule_card.text is missing or empty")
            else:
                word_count = len(rc_text.strip().split())
                if word_count > 8:
                    result.fail(scope, f"rule card has {word_count} words (max 8)")
            rc_in = rule_card.get("in")
            rc_out = rule_card.get("out")
            if not _is_number(rc_in):
                result.fail(scope, "story.rule_card.in must be a number (seconds)")
            elif float(rc_in) > 2.5:
                result.fail(scope, f"rule card starts at {rc_in}s (must be in by <=2.5s)")
            if not _is_number(rc_out):
                result.fail(scope, "story.rule_card.out must be a number (seconds)")
            elif _is_number(rc_in) and float(rc_out) <= float(rc_in):
                result.fail(scope, f"rule card out ({rc_out}s) must be greater than in ({rc_in}s)")
    elif rule_vo is not None:
        if not isinstance(rule_vo, dict):
            result.fail(scope, "story.rule_vo must be an object with {text, in}")
        else:
            if not _is_non_empty_str(rule_vo.get("text")):
                result.fail(scope, "story.rule_vo.text is missing or empty")
            rvo_in = rule_vo.get("in")
            if not _is_number(rvo_in):
                result.fail(scope, "story.rule_vo.in must be a number (seconds)")
            elif float(rvo_in) > 3.0:
                result.fail(scope, f"rule VO starts at {rvo_in}s (must start <=3.0s)")
    else:
        result.fail(scope, "missing story.rule_card (<=8 words, in <=2.5s) or story.rule_vo (in <=3.0s)")

    # new_ideas <= 1
    new_ideas = story.get("new_ideas")
    if not isinstance(new_ideas, int) or isinstance(new_ideas, bool):
        result.fail(scope, "story.new_ideas must be an integer (<=1)")
    elif new_ideas > 1:
        result.fail(scope, f"story.new_ideas is {new_ideas} (max 1 per part)")
    elif new_ideas < 0:
        result.fail(scope, f"story.new_ideas cannot be negative ({new_ideas})")

    # first_time_viewer_test
    if not _is_non_empty_str(story.get("first_time_viewer_test")):
        result.fail(scope, "missing story.first_time_viewer_test (muted 3s cold-viewer sentence)")

    # VO lines, speakers, word count
    vo = story.get("vo")
    computed_words: int | None = None
    if isinstance(vo, list) and vo:
        speakers: set[str] = set()
        total = 0
        for idx, entry in enumerate(vo):
            if not isinstance(entry, dict):
                result.fail(scope, f"story.vo[{idx}] must be an object")
                continue
            speaker = entry.get("speaker")
            if _is_non_empty_str(speaker):
                speakers.add(speaker.strip())
            line_text = entry.get("text")
            if _is_non_empty_str(line_text):
                total += len(line_text.strip().split())
            else:
                result.fail(scope, f"story.vo[{idx}].text is missing or empty")
        if len(speakers) > 2:
            result.fail(scope, f"story.vo has {len(speakers)} speakers (max 2)")
        computed_words = total

    declared_words = story.get("words_total")
    if declared_words is not None and (not isinstance(declared_words, int) or isinstance(declared_words, bool)):
        result.fail(scope, "story.words_total must be an integer")
        declared_words = None

    if computed_words is not None and declared_words is not None and computed_words != declared_words:
        result.warn(
            scope,
            f"story.words_total ({declared_words}) does not match actual VO word count ({computed_words})",
        )

    effective_words = computed_words if computed_words is not None else declared_words
    if effective_words is None:
        result.fail(scope, "unable to determine VO word count (provide story.vo and/or story.words_total)")
    elif runtime_val is not None:
        if 24.0 <= runtime_val <= 26.0:
            if not (25 <= effective_words <= 30):
                result.fail(
                    scope,
                    f"VO word count is {effective_words} for {runtime_val:g}s runtime (must be 25-30 words for a 25s part)",
                )
        else:
            low = round(25.0 * runtime_val / 25.0)
            high = round(30.0 * runtime_val / 25.0)
            if not (low <= effective_words <= high):
                result.warn(
                    scope,
                    f"VO word count is {effective_words} for {runtime_val:g}s runtime (scaled target {low}-{high} words)",
                )

    # Shot count check for 25s parts
    if runtime_val is not None and 24.0 <= runtime_val <= 26.0:
        if len(shots) != 6:
            result.fail(scope, f"expected exactly 6 shots for a {runtime_val:g}s part, found {len(shots)}")

    return runtime_val


def _lint_shots_and_budget(data: dict[str, Any], result: LintResult) -> None:
    shots = data.get("shots")
    if not isinstance(shots, list) or not shots:
        result.fail("SHOTS", "shots must be a non-empty list")
        return

    credit = data.get("credit")
    if not isinstance(credit, dict):
        result.fail("BUDGET", "missing credit block")
        rate_720p = 3.0
        rate_360p = 1.0
        default_outputs = 2
    else:
        r720 = credit.get("rate_720p", 3)
        r360 = credit.get("rate_360p", 1)
        outs = credit.get("outputs_per_gen", 2)
        rate_720p = float(r720) if _is_number(r720) else 3.0
        rate_360p = float(r360) if _is_number(r360) else 1.0
        default_outputs = int(outs) if isinstance(outs, int) and not isinstance(outs, bool) and outs > 0 else 2

    seen_ids: set[str] = set()
    computed_estimate = 0.0
    budget_calculable = True

    for idx, shot in enumerate(shots):
        if not isinstance(shot, dict):
            result.fail(f"SHOT #{idx + 1}", "shot entry must be an object")
            budget_calculable = False
            continue

        shot_id = shot.get("id")
        if not _is_non_empty_str(shot_id):
            scope = f"SHOT #{idx + 1}"
            result.fail(scope, "missing unique shot id")
        else:
            shot_id = shot_id.strip()
            scope = f"SHOT {shot_id}"
            if shot_id in seen_ids:
                result.fail(scope, f"duplicate shot id '{shot_id}'")
            seen_ids.add(shot_id)

        # Slot check
        slot = shot.get("slot")
        slot_len: float | None = None
        if not isinstance(slot, list) or len(slot) != 2 or not all(_is_number(v) for v in slot):
            result.fail(scope, "slot must be a 2-element list [in, out] of numbers")
        else:
            slot_in, slot_out = float(slot[0]), float(slot[1])
            if slot_out <= slot_in:
                result.fail(scope, f"slot end ({slot_out}) must be greater than start ({slot_in})")
            else:
                slot_len = round(slot_out - slot_in, 4)
                if slot_len < 2.5 or slot_len > 5.0:
                    result.fail(scope, f"slot length is {slot_len:g}s (must be 4-5s; 2.5-5s allowed with WARN)")
                elif slot_len < 4.0:
                    result.warn(scope, f"slot length is {slot_len:g}s (target is 4-5s; 2.5-4s allowed for trims)")

        # source_len check
        source_len = shot.get("source_len")
        if not isinstance(source_len, int) or isinstance(source_len, bool) or source_len not in VALID_SOURCE_LENS:
            result.fail(scope, f"source_len must be one of {sorted(VALID_SOURCE_LENS)}, got {source_len!r}")
            budget_calculable = False
        else:
            if slot_len is not None and source_len < slot_len:
                result.fail(scope, f"source_len ({source_len}s) is shorter than slot length ({slot_len:g}s)")

        # start_frame check
        start_frame = shot.get("start_frame")
        if not isinstance(start_frame, dict):
            result.fail(scope, "missing start_frame object {file, sha256}")
        else:
            if not _is_non_empty_str(start_frame.get("file")):
                result.fail(scope, "start_frame.file is missing or empty")
            sha = start_frame.get("sha256")
            if not _is_non_empty_str(sha):
                result.fail(scope, "start_frame.sha256 is missing or empty")
            elif not SHA256_RE.match(sha.strip()):
                result.warn(scope, "start_frame.sha256 is not a 64-character hex digest")

        # Risk tags check
        raw_risk = shot.get("risk", [])
        valid_tags: list[str] = []
        if not isinstance(raw_risk, list):
            result.fail(scope, "risk must be a list of risk tag strings")
        else:
            for tag in raw_risk:
                if not _is_non_empty_str(tag):
                    result.fail(scope, f"invalid risk tag entry: {tag!r}")
                elif tag not in KNOWN_RISK_TAGS:
                    result.fail(scope, f"unknown risk tag '{tag}'")
                else:
                    valid_tags.append(tag)

        # End-state still required for mouth-close and teeth-count
        needs_end_state = [t for t in valid_tags if t in END_STATE_REQUIRED_TAGS]
        if needs_end_state:
            end_state = shot.get("end_state")
            if not isinstance(end_state, dict) or not _is_non_empty_str(end_state.get("file")):
                result.fail(
                    scope,
                    f"risk tag(s) {', '.join(needs_end_state)} require end_state.file (end-state still)",
                )

        # Non-prompt tag checks (frozen-element, digits, text-band)
        guards_list = shot.get("guards", [])
        guards_text = " ".join(str(g) for g in guards_list) if isinstance(guards_list, list) else ""
        pass_list = shot.get("pass", [])
        pass_text = " ".join(str(p) for p in pass_list) if isinstance(pass_list, list) else ""
        edit_fallback = str(shot.get("edit_fallback", "") or "")
        prompt_str = str(shot.get("prompt", "") or "")

        if "frozen-element" in valid_tags:
            if "plate" not in f"{edit_fallback} {guards_text}".lower():
                result.fail(
                    scope,
                    "risk tag 'frozen-element' requires a frozen plate note in edit_fallback or guards",
                )
        if "digits" in valid_tags:
            combined_digits = f"{edit_fallback} {guards_text}".lower()
            if "edit" not in combined_digits and "post" not in combined_digits:
                result.fail(
                    scope,
                    "risk tag 'digits' requires an edit-only / done-in-post note in edit_fallback or guards",
                )
        if "text-band" in valid_tags:
            combined_tb = f"{guards_text} {pass_text} {prompt_str} {edit_fallback}"
            if not TEXT_BAND_RE.search(combined_tb):
                result.fail(
                    scope,
                    "risk tag 'text-band' requires noting clear top band (y 10-20% / top band / text band) in guards, pass, prompt, or edit_fallback",
                )

        # Base prompt checks
        _lint_prompt_text(shot.get("prompt"), scope, valid_tags, result)

        # Retakes R1 and R2 checks
        needs_retakes = [t for t in valid_tags if t in RETAKE_REQUIRED_TAGS]
        retakes = shot.get("retakes")
        if needs_retakes:
            if not isinstance(retakes, dict):
                result.fail(
                    scope,
                    f"risk tag(s) {', '.join(needs_retakes)} require retakes.R1 and retakes.R2",
                )
            else:
                for key in ("R1", "R2"):
                    if not _is_non_empty_str(retakes.get(key)):
                        result.fail(
                            scope,
                            f"risk tag(s) {', '.join(needs_retakes)} missing required retakes.{key}",
                        )
                    else:
                        _lint_prompt_text(retakes[key], f"{scope} {key}", valid_tags, result)
                        if _is_non_empty_str(shot.get("prompt")) and retakes[key].strip() == shot["prompt"].strip():
                            result.warn(f"{scope} {key}", f"retakes.{key} is identical to base prompt")
        elif isinstance(retakes, dict):
            # Validate any optional retakes provided on non-risky shots
            for key in ("R1", "R2"):
                if retakes.get(key) is not None:
                    _lint_prompt_text(retakes[key], f"{scope} {key}", valid_tags, result)

        # Budget accumulation + 360p draft note
        draft_360p = bool(shot.get("draft_360p", False))
        if draft_360p:
            result.note(scope, "draft_360p enabled: counts toward 4-gen cap; verify 360p price on first use")

        if budget_calculable and isinstance(source_len, int) and not isinstance(source_len, bool):
            shot_outputs = shot.get("outputs", default_outputs)
            if not isinstance(shot_outputs, int) or isinstance(shot_outputs, bool) or shot_outputs <= 0:
                result.fail(scope, f"outputs must be a positive integer, got {shot_outputs!r}")
                budget_calculable = False
            else:
                rate = rate_360p if draft_360p else rate_720p
                computed_estimate += source_len * rate * shot_outputs

    # Budget verification
    if isinstance(credit, dict):
        declared_estimate = credit.get("estimate")
        cap = credit.get("cap")

        if not _is_number(declared_estimate):
            result.fail("BUDGET", "credit.estimate is missing or not a number")
        elif budget_calculable:
            if abs(float(declared_estimate) - computed_estimate) > 1e-6:
                result.fail(
                    "BUDGET",
                    f"credit.estimate ({declared_estimate:g}) does not match recomputed sum ({computed_estimate:g})",
                )

        if not _is_number(cap):
            result.fail("BUDGET", "credit.cap is missing or not a number (default 250 per 25s part)")
        else:
            effective_est = computed_estimate if budget_calculable else (
                float(declared_estimate) if _is_number(declared_estimate) else None
            )
            if effective_est is not None and effective_est > float(cap):
                result.fail(
                    "BUDGET",
                    f"credit estimate ({effective_est:g}) exceeds credit cap ({cap:g})",
                )


def lint_shotpack(
    data: dict[str, Any],
    *,
    strict: bool = False,
    allow_unapproved: bool = False,
) -> LintResult:
    """Validate a parsed SHOTPACK dictionary and return structured findings."""
    result = LintResult(strict=strict)

    for field_name in ("series", "standard"):
        if not _is_non_empty_str(data.get(field_name)):
            result.fail("META", f"missing required top-level field '{field_name}'")
    for int_field in ("part", "version"):
        val = data.get(int_field)
        if not isinstance(val, int) or isinstance(val, bool) or val < 1:
            result.fail("META", f"top-level field '{int_field}' must be a positive integer")

    _lint_approvals(data, allow_unapproved=allow_unapproved, result=result)

    shots = data.get("shots")
    shots_list = shots if isinstance(shots, list) else []
    _lint_story(data, shots_list, result)
    _lint_shots_and_budget(data, result)

    return result


def format_report(data: dict[str, Any], result: LintResult, source_label: str = "<memory>") -> str:
    """Format a human-readable PASS/FAIL lint report."""
    series = data.get("series", "?")
    part = data.get("part", "?")
    version = data.get("version", "?")
    verdict = "PASS" if result.passed else "FAIL"

    lines = [
        f"SHOTPACK LINT — {series} P{part} v{version} ({source_label})",
        f"Summary: {len(result.fails)} FAIL, {len(result.warns)} WARN, {len(result.notes)} NOTE"
        + (" [strict]" if result.strict else ""),
    ]

    for finding in result.findings:
        lines.append(f"[{finding.level}] [{finding.scope}] {finding.message}")

    lines.append(f"RESULT: {verdict}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Preflight lint a Pipeline v2 SHOTPACK manifest (shotpack.json)."
    )
    parser.add_argument("path", help="Path to shotpack.json (or shotpack.yaml if PyYAML is installed)")
    parser.add_argument("--strict", action="store_true", help="Treat WARN findings as FAIL")
    parser.add_argument(
        "--allow-unapproved",
        action="store_true",
        help="Downgrade missing approvals.story_animatic_cap from FAIL to WARN (for G1 drafts)",
    )
    args = parser.parse_args(argv)

    path = Path(args.path)
    if not path.is_file():
        print(f"[FAIL] [IO] File not found: {path}", file=sys.stderr)
        return 1

    try:
        data = load_shotpack(path)
    except Exception as exc:  # noqa: BLE001
        print(f"[FAIL] [PARSE] Could not load {path}: {exc}", file=sys.stderr)
        return 1

    result = lint_shotpack(data, strict=args.strict, allow_unapproved=args.allow_unapproved)
    print(format_report(data, result, source_label=str(path)))
    return 0 if result.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
