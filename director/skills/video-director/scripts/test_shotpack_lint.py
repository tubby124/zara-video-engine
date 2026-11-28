#!/usr/bin/env python3
"""Unit tests for shotpack_lint.py (stdlib unittest only)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
EXAMPLE_PATH = SKILL_DIR / "references" / "examples" / "shotpack-example.json"
LINT_SCRIPT = SCRIPT_DIR / "shotpack_lint.py"

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import shotpack_lint as sl  # noqa: E402


class TestShotpackLint(unittest.TestCase):
    def setUp(self) -> None:
        self.base = json.loads(EXAMPLE_PATH.read_text(encoding="utf-8"))

    def _clone(self) -> dict:
        return copy.deepcopy(self.base)

    def _fail_messages(self, result: sl.LintResult) -> list[str]:
        return [f"[{f.scope}] {f.message}" for f in result.fails]

    def test_example_passes_default_and_strict(self) -> None:
        res_default = sl.lint_shotpack(self.base)
        self.assertTrue(res_default.passed, msg=sl.format_report(self.base, res_default))
        self.assertEqual(len(res_default.fails), 0)
        self.assertEqual(len(res_default.warns), 0)

        res_strict = sl.lint_shotpack(self.base, strict=True)
        self.assertTrue(res_strict.passed, msg=sl.format_report(self.base, res_strict))

    def test_cli_passes_example_and_fails_broken_pack(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(LINT_SCRIPT), str(EXAMPLE_PATH), "--strict"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stdout + proc.stderr)
        self.assertIn("RESULT: PASS", proc.stdout)

        broken = self._clone()
        broken["credit"]["cap"] = 100
        with tempfile.TemporaryDirectory() as tmpdir:
            bad_path = Path(tmpdir) / "bad.json"
            bad_path.write_text(json.dumps(broken), encoding="utf-8")
            bad_proc = subprocess.run(
                [sys.executable, str(LINT_SCRIPT), str(bad_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(bad_proc.returncode, 1, msg=bad_proc.stdout + bad_proc.stderr)
            self.assertIn("RESULT: FAIL", bad_proc.stdout)

    def test_soft_verb_fails_in_prompt_and_retake(self) -> None:
        for phrase in (
            "slightly",
            "a fraction",
            "gently",
            "a few millimetres",
            "a few millimeters",
            "hold the camera",
            "steady",
            "last few inches",
        ):
            with self.subTest(phrase=phrase):
                data = self._clone()
                data["shots"][0]["prompt"] = (
                    f"Slow crane up KARMA's back as his hand shifts {phrase} upward. "
                    "Every relief figure stays carved into the stone and never rises out. "
                    "Rear of the head only; he never turns. Top 10-20% sky clear. "
                    "Silent, no speech, no audio."
                )
                res = sl.lint_shotpack(data)
                self.assertFalse(res.passed)
                self.assertTrue(
                    any("banned soft-move wording" in m for m in self._fail_messages(res)),
                    msg=self._fail_messages(res),
                )

        # Also caught inside retakes.R1
        data_r1 = self._clone()
        data_r1["shots"][0]["retakes"]["R1"] = data_r1["shots"][0]["retakes"]["R1"].replace(
            "one strong lift", "a lift that moves slightly"
        )
        res_r1 = sl.lint_shotpack(data_r1)
        self.assertFalse(res_r1.passed)
        self.assertTrue(any("KARMA_P4_S01 R1" in m and "slightly" in m for m in self._fail_messages(res_r1)))

    def test_multi_action_fails_at_two_and_warns_at_one(self) -> None:
        data_fail = self._clone()
        data_fail["shots"][5]["prompt"] = (
            "Slow pull back as she raises her head, then steps forward, and then drops into shadow. "
            "Rear of the head only; he never turns. Silent, no speech, no audio."
        )
        res_fail = sl.lint_shotpack(data_fail)
        self.assertFalse(res_fail.passed)
        self.assertTrue(any("multi-action chain" in m for m in self._fail_messages(res_fail)))

        data_warn = self._clone()
        data_warn["shots"][5]["prompt"] = (
            "Slow pull back as she lifts her gaze, then drops her head into shadow. "
            "Rear of the head only; he never turns. Silent, no speech, no audio."
        )
        res_warn = sl.lint_shotpack(data_warn)
        self.assertTrue(res_warn.passed)
        self.assertEqual(len(res_warn.warns), 1)
        self.assertFalse(sl.lint_shotpack(data_warn, strict=True).passed)

    def test_missing_mouth_guard_fails(self) -> None:
        data = self._clone()
        # S02 is tagged mouth-speak; remove "lower teeth stay hidden"
        data["shots"][1]["prompt"] = data["shots"][1]["prompt"].replace(
            "her lower teeth stay hidden behind the lower lip; ", ""
        )
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("lower teeth stay hidden" in m and "KARMA_P4_S02" in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

    def test_missing_end_state_on_mouth_close_and_teeth_count_fails(self) -> None:
        data_mc = self._clone()
        data_mc["shots"][4]["end_state"] = None  # S05 is mouth-close
        res_mc = sl.lint_shotpack(data_mc)
        self.assertFalse(res_mc.passed)
        self.assertTrue(
            any("mouth-close" in m and "end_state.file" in m for m in self._fail_messages(res_mc)),
            msg=self._fail_messages(res_mc),
        )

        data_tc = self._clone()
        data_tc["shots"][3]["end_state"] = {}  # S04 is teeth-count
        res_tc = sl.lint_shotpack(data_tc)
        self.assertFalse(res_tc.passed)
        self.assertTrue(
            any("teeth-count" in m and "end_state.file" in m for m in self._fail_messages(res_tc)),
            msg=self._fail_messages(res_tc),
        )

    def test_missing_r2_fails(self) -> None:
        data = self._clone()
        del data["shots"][3]["retakes"]["R2"]
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("retakes.R2" in m and "KARMA_P4_S04" in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

    def test_retake_missing_silent_line_fails(self) -> None:
        data = self._clone()
        data["shots"][4]["retakes"]["R2"] = data["shots"][4]["retakes"]["R2"].replace(
            " Silent, no speech, no audio.", ""
        )
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("KARMA_P4_S05 R2" in m and "Silent, no speech, no audio." in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

    def test_rule_card_nine_words_fails(self) -> None:
        data = self._clone()
        data["story"]["rule_card"]["text"] = "Every single word that he speaks costs someone else."
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("rule card has 9 words (max 8)" in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

    def test_rule_vo_alternative_passes_when_within_3s(self) -> None:
        data = self._clone()
        data["story"]["rule_card"] = None
        data["story"]["rule_vo"] = {"text": "Every word he speaks costs someone else.", "in": 2.8}
        res = sl.lint_shotpack(data)
        self.assertTrue(res.passed, msg=sl.format_report(data, res))

        data_late = self._clone()
        data_late["story"]["rule_card"] = None
        data_late["story"]["rule_vo"] = {"text": "Every word he speaks costs someone else.", "in": 3.5}
        res_late = sl.lint_shotpack(data_late)
        self.assertFalse(res_late.passed)
        self.assertTrue(any("rule VO starts at 3.5s" in m for m in self._fail_messages(res_late)))

    def test_seven_shots_fails_for_25s_part(self) -> None:
        data = self._clone()
        extra = copy.deepcopy(data["shots"][5])
        extra["id"] = "KARMA_P4_S07"
        extra["slot"] = [21.0, 25.0]
        data["shots"].append(extra)
        data["credit"]["estimate"] = 210
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("expected exactly 6 shots" in m and "found 7" in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

    def test_approval_text_inside_prompt_fails(self) -> None:
        for forbidden in (
            "APPROVED by Hasan — ",
            "NEEDS HASAN review: ",
            "Hasan's go pending. ",
            "HOLD — ",
            "Draft only: ",
            "DO NOT RENDER: ",
        ):
            with self.subTest(forbidden=forbidden):
                data = self._clone()
                data["shots"][5]["prompt"] = forbidden + data["shots"][5]["prompt"]
                res = sl.lint_shotpack(data)
                self.assertFalse(res.passed)
                self.assertTrue(
                    any("approval/HOLD text" in m for m in self._fail_messages(res)),
                    msg=self._fail_messages(res),
                )

    def test_over_cap_and_estimate_mismatch_fail(self) -> None:
        # Over cap (all shots 8s -> 6*8*3*2 = 288 > 250)
        data = self._clone()
        for shot in data["shots"]:
            shot["source_len"] = 8
        data["credit"]["estimate"] = 288
        res = sl.lint_shotpack(data)
        self.assertFalse(res.passed)
        self.assertTrue(
            any("exceeds credit cap" in m for m in self._fail_messages(res)),
            msg=self._fail_messages(res),
        )

        # Declared estimate mismatch
        data_mis = self._clone()
        data_mis["credit"]["estimate"] = 150
        res_mis = sl.lint_shotpack(data_mis)
        self.assertFalse(res_mis.passed)
        self.assertTrue(
            any("does not match recomputed sum" in m for m in self._fail_messages(res_mis)),
            msg=self._fail_messages(res_mis),
        )

    def test_draft_360p_rate_and_note(self) -> None:
        data = self._clone()
        data["shots"][3]["draft_360p"] = True
        # 5 shots * 5s * 3 * 2 = 150; 1 shot * 5s * 1 * 2 = 10 -> 160
        data["credit"]["estimate"] = 160
        res = sl.lint_shotpack(data, strict=True)
        self.assertTrue(res.passed, msg=sl.format_report(data, res))
        self.assertTrue(
            any(
                "counts toward 4-gen cap; verify 360p price on first use" in n.message
                and n.scope == "SHOT KARMA_P4_S04"
                for n in res.notes
            ),
            msg=res.notes,
        )

    def test_missing_approval_fails_by_default_and_warns_with_allow_unapproved(self) -> None:
        data = self._clone()
        data["approvals"]["story_animatic_cap"] = None
        res_default = sl.lint_shotpack(data)
        self.assertFalse(res_default.passed)
        self.assertTrue(any("story_animatic_cap" in m for m in self._fail_messages(res_default)))

        res_draft = sl.lint_shotpack(data, allow_unapproved=True)
        self.assertTrue(res_draft.passed)
        self.assertTrue(any("story_animatic_cap" in w.message for w in res_draft.warns))

    def test_unknown_risk_tag_and_missing_camera_move_fail(self) -> None:
        data_tag = self._clone()
        data_tag["shots"][5]["risk"].append("mystery-tag")
        res_tag = sl.lint_shotpack(data_tag)
        self.assertFalse(res_tag.passed)
        self.assertTrue(any("unknown risk tag 'mystery-tag'" in m for m in self._fail_messages(res_tag)))

        data_cam = self._clone()
        data_cam["shots"][5]["prompt"] = (
            "The witness lowers her head into shadow in heavy rain. "
            "Rear of the head only; he never turns. Silent, no speech, no audio."
        )
        res_cam = sl.lint_shotpack(data_cam)
        self.assertFalse(res_cam.passed)
        self.assertTrue(any("missing a recognized camera move" in m for m in self._fail_messages(res_cam)))

    def test_short_slot_warns_and_vo_word_count_bounds(self) -> None:
        data_slot = self._clone()
        data_slot["shots"][5]["slot"] = [21.0, 24.0]  # 3.0s -> WARN
        res_slot = sl.lint_shotpack(data_slot)
        self.assertTrue(res_slot.passed)
        self.assertTrue(any("slot length is 3s" in w.message for w in res_slot.warns))

        data_vo = self._clone()
        data_vo["story"]["vo"][0]["text"] = "One word."  # drops total below 25
        data_vo["story"]["words_total"] = 22
        res_vo = sl.lint_shotpack(data_vo)
        self.assertFalse(res_vo.passed)
        self.assertTrue(any("VO word count is 22" in m for m in self._fail_messages(res_vo)))


if __name__ == "__main__":
    unittest.main()
