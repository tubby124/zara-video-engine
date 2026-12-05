#!/usr/bin/env python3
# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Tests for shortpack_lint.py:  python3 -m unittest skills/cinematic-short/scripts/test_shortpack_lint.py"""
import copy
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from shortpack_lint import lint  # noqa: E402

EXAMPLE = json.loads((HERE.parent / "examples" / "short.example.json").read_text())
APPROVAL = {"by": "Hasan", "at": "2026-11-30 10:00 America/Regina", "ref": "t1u"}


def fails(doc, stage="plan"):
    return "\n".join(lint(doc, stage).fails)


class ShortpackLint(unittest.TestCase):
    def setUp(self):
        self.doc = copy.deepcopy(EXAMPLE)

    def shot(self, sid):
        return next(s for s in self.doc["shots"] if s["id"] == sid)

    def test_example_passes_plan(self):
        self.assertEqual(lint(self.doc).fails, [])

    def test_three_pitches(self):
        self.doc["pitches"].pop()
        self.assertIn("exactly 3 premises", fails(self.doc))

    def test_beats_need_because(self):
        self.doc["pitches"][0]["beats"][0] = "The lantern clings harder."
        self.assertIn("because X, Y happens", fails(self.doc))

    def test_reviewer_must_differ_from_writer(self):
        self.doc["review"]["reviewer"] = self.doc["review"]["writer"]
        self.assertIn("reviewer must not be the writer", fails(self.doc))

    def test_picked_must_pass_review(self):
        self.doc["picked"] = "A"
        self.assertIn("did not pass", fails(self.doc))

    def test_storyboard_frame_count(self):
        self.doc["storyboard"]["frames"] = self.doc["storyboard"]["frames"][:5]
        self.assertIn("6-10 frames", fails(self.doc))
        self.doc = copy.deepcopy(EXAMPLE)
        self.doc["storyboard"]["frames"] = self.doc["storyboard"]["frames"][:6]  # KARMA Part 1 runs on 6 frames
        self.assertNotIn("frames", fails(self.doc))

    def test_missing_audio_plan_only_warns_for_voiced_frames(self):
        self.doc.pop("audio_plan", None)
        frames = self.doc["storyboard"]["frames"]
        for frame in frames:
            frame["line"] = " "
        self.assertFalse(any("audio_plan" in w for w in lint(self.doc).warns))
        frames[0]["line"] = "Hello."
        report = lint(self.doc)
        self.assertEqual(report.fails, [])
        self.assertTrue(any("audio_plan" in w for w in report.warns))
        self.doc["audio_plan"] = {"voices": {}}
        self.assertFalse(any("audio_plan" in w for w in lint(self.doc).warns))

    def test_line_word_limit(self):
        self.doc["storyboard"]["frames"][0]["line"] = "one two three four five six seven eight nine"
        self.assertIn("<= 8 words", fails(self.doc))

    def test_key_moment_needs_end_still(self):
        del self.shot("LN04")["end_still"]
        self.assertIn("start+end stills", fails(self.doc))

    def test_hardest_shot_first(self):
        self.doc["generation_order"] = ["LN01", "LN09"]
        self.assertIn("must start with the hardest shot", fails(self.doc))

    def test_max_two_regenerations(self):
        self.shot("LN01")["regenerations"] = 3
        self.assertIn("max 2 per shot", fails(self.doc))

    def test_never_veo(self):
        self.shot("LN01")["engine"] = "Veo 3.1 Fast"
        self.assertIn("never Veo", fails(self.doc))

    def test_state_ledger_required(self):
        self.shot("LN02")["state"] = {}
        self.assertIn("state ledger", fails(self.doc))

    def test_prompt_rules(self):
        s = self.shot("LN01")
        s["prompt"] = "Lumo sways gently on the branch. Approved by Hasan."
        out = fails(self.doc)
        for needle in ("Silent, no speech, no audio.", "camera move", '"gently"', "approved", "flat paper ribbon"):
            self.assertIn(needle, out)

    def test_one_moment_per_shot(self):
        s = self.shot("LN01")
        s["prompt"] = s["prompt"].replace("Slow push in on Lumo as", "Slow push in; Lumo tears, then dims, then falls as")
        self.assertIn("one moment per shot", fails(self.doc))

    def test_crowd_needs_no_markings(self):
        s = self.shot("LN03")
        s["prompt"] = s["prompt"].replace("No markings on the other lanterns; they are plain paper. ", "")
        self.assertIn("no markings", fails(self.doc))

    def test_max_five_guards(self):
        self.shot("LN01")["guards"] = ["a", "b", "c", "d", "e", "f"]
        self.assertIn("max 5 targeted guards", fails(self.doc))

    def test_stages_require_approvals(self):
        self.assertIn("approval #1", fails(self.doc, "shots"))
        self.doc["approvals"]["storyboard"] = APPROVAL
        self.assertEqual(lint(self.doc, "shots").fails, [])
        self.assertIn("full script", fails(self.doc, "edit"))
        self.doc["approvals"]["script"] = APPROVAL
        out = fails(self.doc, "publish")
        self.assertIn("approval #2", out)
        self.assertIn("exact caption", out)
        self.doc["approvals"]["cut"] = APPROVAL
        self.doc["approvals"]["caption"] = APPROVAL
        self.assertIn("no exact caption text", fails(self.doc, "publish"))
        self.doc["caption"] = "A paper lantern, torn and alone."
        self.assertEqual(lint(self.doc, "publish").fails, [])


GATE_A = {"reviewer": "claude-12yo-reader", "one_sentence_retell": "A torn lantern lets go and finds the others.",
          "metaphor_leap": False, "verdict": "pass"}


class FireEngine(unittest.TestCase):
    """engine_profile "fire": KARMA story + INHALE fake-physics + PUFF snap rules become hard fails."""

    def setUp(self):
        self.doc = copy.deepcopy(EXAMPLE)
        self.doc["engine_profile"] = "fire"
        self.doc["storyboard"]["rule_card"] = "Lanterns rise only together"
        self.doc["review"]["paper_cut_12yo"] = dict(GATE_A)
        self.doc["approvals"]["storyboard"] = APPROVAL

    def shot(self, sid):
        return next(s for s in self.doc["shots"] if s["id"] == sid)

    def test_fire_example_passes_through_shots(self):
        self.assertEqual(lint(self.doc).fails, [])
        self.assertEqual(lint(self.doc, "shots").fails, [])

    def test_unknown_profile_fails(self):
        self.doc["engine_profile"] = "Fire"
        self.assertIn("unknown profile", fails(self.doc))

    def test_runtime_24_to_60(self):
        sb = self.doc["storyboard"]
        sb["runtime"] = 24
        self.assertNotIn("runtime", fails(self.doc))
        sb["runtime"] = 23
        self.assertIn("24-60 seconds", fails(self.doc))
        sb["runtime"] = 61
        self.assertIn("24-60 seconds", fails(self.doc))
        sb["runtime"] = 50
        self.assertTrue(any("25-35s" in w for w in lint(self.doc).warns))
        sb["runtime"] = 32
        self.assertFalse(any("storyboard.runtime" in w for w in lint(self.doc).warns))

    def test_rule_card(self):
        sb = self.doc["storyboard"]
        sb["rule_card"] = "one two three four five six seven eight"
        self.assertIn("<= 7 words", fails(self.doc))
        sb["rule_card"] = "  "
        self.assertIn("rule_card: empty", fails(self.doc))
        del sb["rule_card"]
        self.assertIn("fire profile needs a rule_card", fails(self.doc))

    def test_rule_card_optional_on_legacy(self):
        legacy = copy.deepcopy(EXAMPLE)
        self.assertFalse(any("rule_card" in x for x in lint(legacy).fails + lint(legacy).warns))
        legacy["storyboard"]["rule_card"] = "one two three four five six seven eight"
        self.assertIn("<= 7 words", fails(legacy))

    def test_everyday_human_hero(self):
        self.doc["pitches"][1]["formula"]["hero"] = "a tired farmer"
        self.assertIn("mouth/face morphs", fails(self.doc))
        legacy = copy.deepcopy(EXAMPLE)
        legacy["pitches"][1]["formula"]["hero"] = "a tired farmer"
        self.assertEqual(lint(legacy).fails, [])
        self.assertTrue(any("mouth/face morphs" in w for w in lint(legacy).warns))
        for hero in ("a stone farmer colossus", "a faceless woman of smoke", "a clockwork man", "a mailman's fox"):
            self.doc["pitches"][1]["formula"]["hero"] = hero
            self.assertNotIn("mouth/face morphs", fails(self.doc), hero)
        self.doc["pitches"][1]["formula"]["hero"] = "the Mandalorian"  # word boundary: "man" inside a word is fine
        self.assertNotIn("mouth/face morphs", fails(self.doc))

    def test_gate_a_required_from_shots_stage(self):
        del self.doc["review"]["paper_cut_12yo"]
        self.assertNotIn("Gate A", fails(self.doc, "plan"))
        self.assertIn("Gate A missing", fails(self.doc, "shots"))
        legacy = copy.deepcopy(EXAMPLE)
        legacy["approvals"]["storyboard"] = APPROVAL
        self.assertEqual(lint(legacy, "shots").fails, [])

    def test_gate_a_fields(self):
        g = self.doc["review"]["paper_cut_12yo"]
        g["metaphor_leap"] = True
        self.assertIn("metaphor_leap must be false", fails(self.doc))
        g["metaphor_leap"] = "no"
        self.assertIn("metaphor_leap must be false", fails(self.doc))
        del g["metaphor_leap"]
        self.assertIn("metaphor_leap must be false", fails(self.doc))
        g.update(GATE_A, reviewer=self.doc["review"]["writer"])
        self.assertIn("paper_cut_12yo: reviewer must not be the writer", fails(self.doc))
        g.update(GATE_A, reviewer="")
        self.assertIn("needs a reviewer", fails(self.doc))
        g.update(GATE_A, one_sentence_retell=" ")
        self.assertIn("one_sentence_retell", fails(self.doc))
        g.update(GATE_A, verdict="fail")
        self.assertIn('verdict must be "pass"', fails(self.doc))
        self.doc["review"]["paper_cut_12yo"] = "pass"
        self.assertIn("must be an object", fails(self.doc))

    def test_gate_a_validated_on_legacy_when_given(self):
        legacy = copy.deepcopy(EXAMPLE)
        legacy["review"]["paper_cut_12yo"] = dict(GATE_A, metaphor_leap=True)
        self.assertIn("metaphor_leap must be false", fails(legacy))

    def test_duration_s(self):
        s = self.shot("LN02")
        for bad in (0, -1, 11, "4", True):
            s["duration_s"] = bad
            self.assertIn("duration_s must be", fails(self.doc), bad)
        s["duration_s"] = 8
        self.assertNotIn("duration_s", fails(self.doc))
        self.assertTrue(any("cost 2x" in w for w in lint(self.doc).warns))
        s["duration_s"] = 4
        self.assertFalse(any("cost 2x" in w for w in lint(self.doc).warns))

    def test_takes(self):
        warns = lambda: "\n".join(lint(self.doc).warns)  # noqa: E731
        self.shot("LN02")["takes"] = 1  # plain link shot: 4s x1 is fine (INHALE)
        self.assertNotIn("shots[LN02]", warns())
        self.shot("LN02")["takes"] = 3
        self.assertIn("takes must be 1 or 2", warns())
        self.shot("LN04")["takes"] = 1  # key moment
        self.shot(self.doc["hardest_shot"])["takes"] = 1
        self.assertIn("shots[LN04]: the hardest shot and key_moment shots get two takes", warns())
        self.assertIn(f"shots[{self.doc['hardest_shot']}]: the hardest shot", warns())

    def test_start_only_default(self):
        self.shot("LN02")["end_still"] = "stills/LN02_end.png"
        self.assertIn("start-only", fails(self.doc))
        legacy = copy.deepcopy(EXAMPLE)
        next(s for s in legacy["shots"] if s["id"] == "LN02")["end_still"] = "stills/LN02_end.png"
        self.assertEqual(lint(legacy).fails, [])
        self.assertTrue(any("start-only" in w for w in lint(legacy).warns))

    def test_key_moment_cap(self):
        for sid in ("LN02", "LN05"):
            self.shot(sid).update(key_moment=True, end_still=f"stills/{sid}_end.png")
        self.assertIn("cap key_moment", fails(self.doc))  # 4 key moments
        legacy = copy.deepcopy(EXAMPLE)
        for s in legacy["shots"]:
            if s["id"] in ("LN02", "LN05"):
                s.update(key_moment=True, end_still=f"stills/{s['id']}_end.png")
        self.assertNotIn("cap key_moment", fails(legacy))
        self.assertTrue(any("cap key_moment" in w for w in lint(legacy).warns))

    def test_inward_motion_needs_reverse(self):
        s = self.shot("LN02")
        s["inward_motion"] = True
        self.assertIn("edit_reverse: true", fails(self.doc))
        s["edit_reverse"] = True
        self.assertNotIn("inward_motion", fails(self.doc))
        s["prompt"] = s["prompt"].replace("Silent, no speech", "Lumo inhales the smoke. Silent, no speech")
        self.assertIn('not "inhales"', fails(self.doc))
        s["prompt"] = s["prompt"].replace("inhales the smoke", "sucks in the smoke")
        self.assertIn('not "sucks in"', fails(self.doc))
        s["prompt"] = s["prompt"].replace("sucks in the smoke", "exhales the smoke outward")
        self.assertNotIn("inward_motion", fails(self.doc))

    def test_impact_beat_cuts_before_contact(self):
        s = self.shot("LN02")
        s["impact_beat"] = True
        self.assertIn("cut_before_impact", fails(self.doc))
        s["cut_before_impact"] = "yes"
        self.assertIn("cut_before_impact", fails(self.doc))
        s["cut_before_impact"] = True
        self.assertNotIn("impact_beat", fails(self.doc))

    def test_climb_or_grip_bakes_contact(self):
        s = self.shot("LN02")
        s["climb_or_grip"] = True
        self.assertIn("baked_contact", fails(self.doc))
        s["baked_contact"] = True
        self.assertNotIn("climb_or_grip", fails(self.doc))


if __name__ == "__main__":
    unittest.main()
