#!/usr/bin/env python3
# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Tests for render.py:  python3 -m unittest templates/cinematic-short/test_render.py
Set CINEMATIC_SHORT_RENDER_TEST=1 to also run a tiny real ffmpeg render (needs ffmpeg; writes to a temp folder)."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import render  # noqa: E402


class Validate(unittest.TestCase):
    def test_example_is_valid_shape(self):
        tl = json.loads((HERE / "example.json").read_text())
        errors, _ = render.validate(tl, HERE, check_files=False)
        self.assertEqual(errors, [])

    def test_bad_trim(self):
        errors, _ = render.validate({"clips": [{"src": "a.mp4", "in": 3, "out": 2}]}, check_files=False)
        self.assertTrue(any("in\" < \"out" in e for e in errors))

    def test_long_clip_warns_dead_tail(self):
        _, warns = render.validate({"clips": [{"src": "a.mp4", "in": 0, "out": 7}]}, check_files=False)
        self.assertTrue(any("dead-tail" in w for w in warns))

    def test_card_after_picture(self):
        tl = {"clips": [{"src": "a.mp4", "in": 0, "out": 4}], "cards": [{"png": "c.png", "in": 1, "out": 9}]}
        errors, _ = render.validate(tl, check_files=False)
        self.assertTrue(any("after the picture" in e for e in errors))

    def test_swell_pair(self):
        tl = {"clips": [{"src": "a.mp4", "in": 0, "out": 4}], "audio": {"music": {"file": "m.mp3", "swell_at": 3}}}
        errors, _ = render.validate(tl, check_files=False)
        self.assertTrue(any("swell_in_file" in e for e in errors))


class FireValidate(unittest.TestCase):
    CLIP = {"src": "a.mp4", "in": 0, "out": 4}

    def errors(self, tl):
        return "\n".join(render.validate(tl, check_files=False)[0])

    def test_runtime_warns_under_24(self):
        _, warns = render.validate({"clips": [dict(self.CLIP)] * 6}, check_files=False)  # 24s
        self.assertFalse(any("picture runs" in w for w in warns))
        _, warns = render.validate({"clips": [dict(self.CLIP)] * 5}, check_files=False)  # 20s
        self.assertTrue(any("24-60s" in w for w in warns))

    def test_segments(self):
        tl = {"clips": [{"src": "a.mp4", "segments": [[0.3, 1.4], [2.45, 4.0]]}]}
        self.assertEqual(self.errors(tl), "")
        _, warns = render.validate(tl, check_files=False)
        self.assertTrue(any("2.65s" in w for w in warns))  # picture length counts the kept segments only
        for bad in ([], [[1.4, 0.3]], [[-1, 2]], [[0, 1, 2]], [["0", 1]], "0-1"):
            tl["clips"][0]["segments"] = bad
            self.assertIn("\"segments\" must be", self.errors(tl), bad)
        tl["clips"][0].update(segments=[[0, 1]], out=3)
        self.assertIn("not both", self.errors(tl))

    def test_focus(self):
        tl = {"clips": [dict(self.CLIP, focus=[0.2, 0.4], zoom=[1.3, 1.45])]}
        self.assertEqual(self.errors(tl), "")
        for bad in ([1.2, 0.5], [0.5], "left", [0.5, -0.1]):
            tl["clips"][0]["focus"] = bad
            self.assertIn("\"focus\" must be", self.errors(tl))

    def test_shake_and_flash_ranges(self):
        tl = {"clips": [dict(self.CLIP)], "shake": [{"t": 1.0}], "flash": [{"t": 2.0}, {"t": 2.5, "color": "#ffd26a"}]}
        self.assertEqual(self.errors(tl), "")
        for bad, needle in (({"t": -1}, "needs \"t\" >= 0"), ({"t": 1, "dur": 0}, "\"dur\""), ({"t": 1, "dur": 2}, "\"dur\""),
                            ({"t": 1, "px": 1}, "\"px\""), ({"t": 1, "px": 81}, "\"px\""), ({"t": 1, "freq": 60}, "\"freq\""),
                            ({"t": 1, "freq": 4}, "\"freq\"")):
            tl["shake"] = [bad]
            self.assertIn(f"shake[0]: {needle}", self.errors(tl), bad)
        tl["shake"] = []
        for bad, needle in (({"t": 1, "dur": 0.6}, "\"dur\""), ({"t": 1, "amount": 0}, "\"amount\""),
                            ({"t": 1, "amount": 1.1}, "\"amount\""), ({"t": 1, "color": "red"}, "\"color\""),
                            ({"t": 1, "color": "#FFF"}, "\"color\"")):
            tl["flash"] = [bad]
            self.assertIn(f"flash[0]: {needle}", self.errors(tl), bad)
        tl["flash"] = [{"t": 9}]
        self.assertTrue(any("after the picture" in w for w in render.validate(tl, check_files=False)[1]))

    def test_flash_color(self):
        self.assertEqual(render.flash_color("gold"), "0xFFD26A")
        self.assertEqual(render.flash_color("White"), "white")
        self.assertEqual(render.flash_color("#a1b2c3"), "0xA1B2C3")
        self.assertIsNone(render.flash_color("#a1b2c"))
        self.assertIsNone(render.flash_color(3))

    def test_shake_expr(self):
        self.assertEqual(render.shake_expr([]), "0")
        x = render.shake_expr([{"t": 1.0}])
        self.assertIn("between(t,1.0000,1.1600)", x)  # default dur 0.16
        self.assertIn("18.000*(1-(t-1.0000)/0.1600)*sin(2*PI*28.000*", x)
        y = render.shake_expr([{"t": 1.0, "px": 10, "freq": 20}, {"t": 3.0}], "y")
        self.assertIn("cos(2*PI*26.000*", y)  # y at 1.3x the frequency
        self.assertEqual(y.count("between("), 2)

    def test_cards_text_fields(self):
        tl = {"clips": [dict(self.CLIP)], "cards": [{"text": "THE RULE", "position": "middle", "in": 0, "out": 2}]}
        self.assertIn("\"position\"", self.errors(tl))
        tl["cards"][0].update(position="center", y=1.4)
        self.assertIn("\"y\"", self.errors(tl))


GROUPS = [{"in": 1.0, "out": 2.2, "words": [{"word": "Lanterns", "in": 1.0, "out": 1.4},
                                              {"word": "rise", "in": 1.5, "out": 1.9}]}]
VO_TIMINGS = {"F01": {"file": "/abs/vo/F01.wav", "speaker": "Narrator", "text": "the lantern rises with the others",
                      "duration": 2.0, "words": [{"text": w, "start": a, "end": b} for w, a, b in (
                          ("the", 0.0, 0.2), ("lantern", 0.25, 0.6), ("rises", 0.65, 0.9), ("with", 0.95, 1.1),
                          ("the", 1.12, 1.25), ("others", 1.3, 1.8))]}}


class Captions(unittest.TestCase):
    def tl(self, cap, **kw):
        return {"clips": [{"src": "a.mp4", "in": 0, "out": 4}] * 2, "captions": cap, **kw}

    def test_groups_validate(self):
        self.assertEqual(render.validate(self.tl({"groups": GROUPS}), check_files=False)[0], [])
        errors = render.validate(self.tl({"groups": [{"in": 1, "out": 2, "words": [{"word": "", "in": 1, "out": 2}]}]}),
                                 check_files=False)[0]
        self.assertTrue(any("\"words\" must be" in e for e in errors))
        errors = render.validate(self.tl({"groups": GROUPS, "vo_timings": "v.json"}), check_files=False)[0]
        self.assertTrue(any("exactly one" in e for e in errors))
        errors = render.validate(self.tl({"groups": GROUPS, "words_per_group": 0, "y": 2}), check_files=False)[0]
        self.assertTrue(any("words_per_group" in e for e in errors) and any("captions.y" in e for e in errors))

    def test_chunk_words_never_strands_weak_tail(self):
        ws = [{"word": w} for w in "the lantern rises with the others".split()]
        chunks = [[w["word"] for w in c] for c in render.chunk_words(ws, 4, 26)]
        self.assertEqual(chunks, [["the", "lantern", "rises"], ["with", "the", "others"]])
        ws = [{"word": w} for w in "unbreakable lanterns everywhere".split()]
        chunks = render.chunk_words(ws, 4, 26)  # max_chars splits before the word limit
        self.assertEqual([len(c) for c in chunks], [2, 1])

    def test_vo_timings_mapped_onto_vo_track(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "vo_timings.json").write_text(json.dumps(VO_TIMINGS))
            tl = self.tl({"vo_timings": "vo_timings.json"}, audio={"vo": [{"file": "audio/vo/F01.wav", "t": 3.0}]})
            groups = render.caption_groups(tl, d)
            self.assertEqual([[w["word"] for w in g["words"]] for g in groups],
                             [["the", "lantern", "rises"], ["with", "the", "others"]])
            self.assertAlmostEqual(groups[0]["words"][1]["in"], 3.25)
            self.assertAlmostEqual(groups[0]["out"], 3.95)  # hold is cut at the next group's first word
            self.assertAlmostEqual(groups[1]["out"], 4.8 + 0.25)
            states = render.caption_states(groups)
            self.assertEqual(len(states), 6)
            self.assertEqual(states[1][:2], (("the", "lantern", "rises"), 1))
            for prev, nxt in zip(states, states[1:]):
                self.assertLessEqual(prev[3], nxt[2] + 1e-9)  # no overlapping word states
            # the list form and explicit offsets work too
            lines = {"lines": [{"frame_id": "F09", "words": [{"word": "Alone", "start": 0.1, "end": 0.5}]}]}
            (d / "lines.json").write_text(json.dumps(lines))
            tl = self.tl({"vo_timings": "lines.json", "offsets": {"F09": 10}})
            self.assertAlmostEqual(render.caption_groups(tl, d)[0]["in"], 10.1)
            self.assertFalse(any("captions" in e for e in render.validate(tl, d, check_files=True)[0]))
            tl = self.tl({"vo_timings": "lines.json"})
            self.assertTrue(any("not placed in audio.vo" in e for e in render.validate(tl, d)[0]))

    def test_card_caption_overlap_warns(self):
        tl = self.tl({"groups": GROUPS}, cards=[{"text": "RULE", "y": 0.7, "in": 0.5, "out": 1.5}])
        self.assertTrue(any("within 0.12 of the captions" in w for w in render.validate(tl, check_files=False)[1]))
        tl["cards"][0].update(**{"in": 2.5, "out": 3.0})  # same band, different time: fine
        self.assertFalse(any("within 0.12" in w for w in render.validate(tl, check_files=False)[1]))
        tl["cards"][0].update(**{"in": 0.5, "out": 1.5, "y": 0.138})  # same time, top band: fine
        self.assertFalse(any("within 0.12" in w for w in render.validate(tl, check_files=False)[1]))

    def test_html_pages(self):
        page = render.caption_html(("the", "<lantern>"), 1, {})
        self.assertIn("rgba(10,10,14,0.82)", page)
        self.assertIn("rgba(201,162,92,0.38)", page)
        self.assertIn("<span class='on'>&lt;lantern&gt;</span>", page)
        self.assertIn("#FFD26A", page)
        card = render.card_html({"text": "THE RULE", "subtext": "Day 1"})
        self.assertIn("#C9A25C", card)
        self.assertIn("#F4EBD9", card)
        self.assertLess(card.index("THE RULE"), card.index("Day 1"))
        if render.find_cinzel():
            self.assertIn("Cinzel-Variable.ttf", card)

    def test_find_browser_binary(self):
        old = {k: os.environ.get(k) for k in ("CHROME_PATH", "CINEMATIC_SHORT_NO_BROWSER")}
        try:
            with tempfile.NamedTemporaryFile() as f:
                os.environ["CHROME_PATH"] = f.name
                os.environ.pop("CINEMATIC_SHORT_NO_BROWSER", None)
                self.assertEqual(render.find_browser_binary(), f.name)
                os.environ["CINEMATIC_SHORT_NO_BROWSER"] = "1"
                self.assertIsNone(render.find_browser_binary())
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


class Helpers(unittest.TestCase):
    def test_music_offset_lands_swell_on_action(self):
        self.assertAlmostEqual(render.music_offset({"t": 0, "swell_at": 26.6, "swell_in_file": 31.0}), 4.4)
        self.assertAlmostEqual(render.music_offset({"t": 2, "swell_at": 12, "swell_in_file": 10}), 0.0)
        self.assertAlmostEqual(render.music_offset({"offset": 3.5}), 3.5)

    def test_glow_expr(self):
        self.assertEqual(render.glow_expr([]), "0")
        self.assertIn("exp(-pow((T-", render.glow_expr([{"t": 5, "dur": 1, "amount": 0.5}]))

    def test_parse_loudnorm_with_footer(self):
        err = ('[Parsed_loudnorm_0 @ 0x1] \n{\n "input_i" : "-20.10",\n "input_tp" : "-3.00",\n "input_lra" : "5.0",\n'
               ' "input_thresh" : "-30.0",\n "target_offset" : "0.1"\n}\n[out#0/null @ 0x2] video:0kB audio:1kB')
        self.assertEqual(render.parse_loudnorm_json(err)["input_i"], "-20.10")

    def test_parse_ebur128(self):
        err = "Summary:\n\n  Integrated loudness:\n    I:         -14.1 LUFS\n  True peak:\n    Peak:       -2.3 dBFS\n"
        self.assertEqual(render.parse_ebur128(err), (-14.1, -2.3))


@unittest.skipUnless(os.environ.get("CINEMATIC_SHORT_RENDER_TEST") == "1", "set CINEMATIC_SHORT_RENDER_TEST=1")
class TinyRender(unittest.TestCase):
    def test_render_and_loudness(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            ff = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
            for i, color in enumerate(["red", "blue"]):
                subprocess.run(ff + ["-f", "lavfi", "-i", f"testsrc2=size=360x640:rate=24:duration=4",
                                     "-f", "lavfi", "-i", "sine=f=440:d=4", "-shortest", str(d / f"c{i}.mp4")], check=True)
            subprocess.run(ff + ["-f", "lavfi", "-i", "sine=f=220:d=10", str(d / "music.wav")], check=True)
            subprocess.run(ff + ["-f", "lavfi", "-i", "sine=f=880:d=0.4", str(d / "hit.wav")], check=True)
            tl = {"title": "TEST", "clips": [{"shot": "A", "src": "c0.mp4", "in": 0.2, "out": 3.2, "zoom": [1.0, 1.05]},
                                             {"shot": "B", "src": "c1.mp4", "in": 0.0, "out": 3.0, "fade_out": 0.3}],
                  "black_tail": 0.2, "glow": [{"t": 4.0, "dur": 0.6, "amount": 0.6}],
                  "audio": {"music": {"file": "music.wav", "gain_db": -12, "duck_db": -8, "fade_in": 0.3, "fade_out": 0.5},
                            "vo": [{"file": "hit.wav", "t": 1.0}],
                            "sfx": [{"file": "hit.wav", "t": 3.0, "gain_db": -6}], "silence": [[5.0, 5.5]]}}
            (d / "timeline.json").write_text(json.dumps(tl))
            rep = render.render(d / "timeline.json", d / "out")
            self.assertAlmostEqual(rep["duration"], 6.2, delta=0.15)
            self.assertLessEqual(abs(rep["loudness"]["lufs"] + 14), 0.6)
            self.assertLessEqual(rep["loudness"]["true_peak"], -1.0)
            out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                  "stream=width,height,r_frame_rate", "-of", "csv=p=0", rep["file"]],
                                 capture_output=True, text=True).stdout.strip()
            self.assertEqual(out, "1080,1920,30/1")
            g = subprocess.run([sys.executable, str(HERE / "gate_d.py"), rep["file"], "--out", str(d / "gd"), "--report-only"],
                               capture_output=True, text=True)
            self.assertEqual(g.returncode, 0, g.stderr)
            res = json.loads((d / "gd" / "gate-d.json").read_text())
            self.assertTrue(res["hard"]["1080x1920"] and res["hard"]["30 fps"])
            self.assertFalse(res["hard"]["24-60s"])  # the test clip is 6s
            self.assertTrue((d / "gd" / "contact.jpg").stat().st_size > 0)
            self.assertIn("Human checks", (d / "gd" / "GATE-D.md").read_text())


def frame_rgb(path, t, w=54, h=96, crop=None):
    vf = (f"crop={crop}," if crop else "") + f"scale={w}:{h}"
    return subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", str(t), "-i", str(path), "-frames:v", "1",
                           "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout


def mean_diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


def gold_pixels(raw):
    px = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    return sum(1 for r, g, b in px if r > 200 and g > 160 and b < 150 and r - b > 80)


@unittest.skipUnless(os.environ.get("CINEMATIC_SHORT_RENDER_TEST") == "1", "set CINEMATIC_SHORT_RENDER_TEST=1")
class FireRender(unittest.TestCase):
    """Real ffmpeg (+ headless Chromium when present): warp-skip segments, off-centre focus, shake, flash, text card,
    word-pop captions from an audio_elevenlabs.py vo_timings.json."""

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        d = cls.d = Path(cls._tmp.name)
        ff = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
        subprocess.run(ff + ["-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=24:duration=4", str(d / "c0.mp4")], check=True)
        subprocess.run(ff + ["-f", "lavfi", "-i", "color=c=0x303040:size=720x1280:rate=24:duration=4", str(d / "c1.mp4")],
                       check=True)
        (d / "vo").mkdir()
        subprocess.run(ff + ["-f", "lavfi", "-i", "sine=f=330:d=2", str(d / "vo" / "F01.wav")], check=True)
        (d / "vo_timings.json").write_text(json.dumps(VO_TIMINGS))
        cls.text_ok = bool(render.find_browser_binary()) or render.has_filter("drawtext")
        tl = {"clips": [{"shot": "A", "src": "c0.mp4", "segments": [[0.3, 1.4], [2.45, 4.0]], "zoom": [1.3, 1.45],
                         "focus": [0.2, 0.4]},
                        {"shot": "B", "src": "c1.mp4", "in": 0, "out": 3}],
              "shake": [{"t": 1.0, "dur": 0.3, "px": 24}], "flash": [{"t": 2.0, "dur": 0.1, "color": "gold"}],
              "audio": {"vo": [{"file": "vo/F01.wav", "t": 3.0}]}}
        if cls.text_ok:
            tl["cards"] = [{"text": "THE RULE", "subtext": "Lanterns rise together", "in": 0.1, "out": 1.8}]
            tl["captions"] = {"vo_timings": "vo_timings.json"}
        (d / "timeline.json").write_text(json.dumps(tl))
        cls.rep = render.render(d / "timeline.json", d / "out", keep=True)
        cls.base = d / "out" / ".short-work" / "picture.mp4"
        cls.fx = d / "out" / ".short-work" / "picture_fx.mp4"

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_segments_skip_the_warp(self):
        self.assertAlmostEqual(self.rep["clips"][0]["on_screen"], 2.65, delta=0.05)
        self.assertEqual(self.rep["clips"][0]["segments"], [[0.3, 1.4], [2.45, 4.0]])
        self.assertAlmostEqual(self.rep["duration"], 5.65, delta=0.15)

    def test_focus_moves_the_crop(self):
        outs = []
        for i, focus in enumerate(([0.0, 0.0], [1.0, 1.0])):
            out = self.d / f"focus{i}.mp4"
            render.render_piece({"in": 0, "out": 1, "zoom": [1.4, 1.4], "focus": focus}, self.d / "c0.mp4", out)
            outs.append(frame_rgb(out, 0.5))
        self.assertGreater(mean_diff(*outs), 10)

    def test_shake_only_inside_its_window(self):
        self.assertGreater(mean_diff(frame_rgb(self.base, 1.1), frame_rgb(self.fx, 1.1)), 4)
        self.assertLess(mean_diff(frame_rgb(self.base, 2.5), frame_rgb(self.fx, 2.5)), 2)

    def test_gold_flash(self):
        raw = frame_rgb(self.fx, 2.04)
        r, g, b = (sum(raw[i::3]) / (len(raw) / 3) for i in range(3))
        self.assertGreater(r, 190)
        self.assertGreater(r, b + 60)

    def test_clear_error_without_browser_or_drawtext(self):
        if render.has_filter("drawtext"):
            self.skipTest("this ffmpeg has drawtext, so the fallback works")
        old = os.environ.get("CINEMATIC_SHORT_NO_BROWSER")
        os.environ["CINEMATIC_SHORT_NO_BROWSER"] = "1"
        try:
            for tl in ({"cards": [{"text": "RULE", "in": 0, "out": 1}]}, {"captions": {"groups": GROUPS}}):
                with self.assertRaisesRegex(RuntimeError, "headless Chrome"):
                    render.render_fx(tl, self.d, self.base, self.d)
        finally:
            if old is None:
                os.environ.pop("CINEMATIC_SHORT_NO_BROWSER", None)
            else:
                os.environ["CINEMATIC_SHORT_NO_BROWSER"] = old

    def test_card_and_word_pop_captions(self):
        if not self.text_ok:
            self.skipTest("no headless browser and no drawtext")
        top = "1080:300:0:120"
        self.assertGreater(mean_diff(frame_rgb(self.base, 0.6, 108, 30, top), frame_rgb(self.fx, 0.6, 108, 30, top)), 3)
        band = "1080:220:0:1350"
        self.assertEqual(gold_pixels(frame_rgb(self.base, 3.4, 270, 55, band)), 0)
        lit = gold_pixels(frame_rgb(self.fx, 3.4, 270, 55, band))  # "lantern" is being spoken: gold word in the pill
        if render.find_browser_binary():
            self.assertGreater(lit, 20)
        self.assertGreater(mean_diff(frame_rgb(self.base, 3.4, 270, 55, band), frame_rgb(self.fx, 3.4, 270, 55, band)), 3)
        self.assertLess(mean_diff(frame_rgb(self.base, 2.6, 270, 55, band), frame_rgb(self.fx, 2.6, 270, 55, band)), 2)


if __name__ == "__main__":
    unittest.main()
