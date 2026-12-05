"""Invariant and crash-hardening tests for qa.py, signature.py, and signature_kit.py.

Runs on bare Python 3 stdlib without requiring cv2/numpy/lighting to be installed.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
PIPELINE_DIR = REPO_ROOT / 'engine' / 'pipeline'
SHARED_DIR = REPO_ROOT / 'engine' / 'library' / '_shared'


def _install_stubs_if_missing():
    if 'numpy' not in sys.modules:
        try:
            import numpy  # noqa: F401
        except ImportError:
            class _FakeArray:
                def __init__(self, shape=(2, 2, 3), dtype='float32', data=None):
                    self.shape = tuple(shape)
                    self.ndim = len(self.shape)
                    self.dtype = dtype
                    self.size = 1
                    for dim in self.shape:
                        self.size *= max(0, int(dim))
                    self.data = data

                def astype(self, dtype):
                    return _FakeArray(self.shape, dtype, self.data)

                def reshape(self, *shape):
                    if len(shape) == 1 and isinstance(shape[0], (tuple, list)):
                        shape = tuple(shape[0])
                    return _FakeArray(shape, self.dtype, self.data)

                def copy(self):
                    return _FakeArray(self.shape, self.dtype, self.data)

                def max(self, axis=None):
                    return _FakeArray((self.shape[1],) if axis == 0 and len(self.shape) > 1 else (1,), self.dtype)

                def __len__(self):
                    return self.shape[0] if self.shape else 0

                def __getitem__(self, idx):
                    return self

                def __setitem__(self, idx, val):
                    pass

                def __mul__(self, other):
                    return self

                def __rmul__(self, other):
                    return self

                def __truediv__(self, other):
                    return self

                def __add__(self, other):
                    return self

                def __sub__(self, other):
                    return self

                def __rsub__(self, other):
                    return self

                def __matmul__(self, other):
                    return self

                def __gt__(self, other):
                    return self

            np_mod = types.ModuleType('numpy')
            np_mod.uint8 = 'uint8'
            np_mod.int32 = 'int32'
            np_mod.float32 = lambda x=None: _FakeArray((len(x),) if isinstance(x, (list, tuple)) else (1,), 'float32', x)
            np_mod.float64 = 'float64'
            np_mod.zeros = lambda shape, dtype='float32': _FakeArray(shape, dtype)
            np_mod.ones = lambda shape, dtype='float32': _FakeArray(shape, dtype)
            np_mod.zeros_like = lambda arr: _FakeArray(getattr(arr, 'shape', (2, 2)), getattr(arr, 'dtype', 'float32'))
            np_mod.asarray = lambda x, dtype=None: x if isinstance(x, _FakeArray) else _FakeArray((1,), dtype or 'float32', x)
            np_mod.array = np_mod.asarray
            np_mod.frombuffer = lambda buf, dtype='uint8': _FakeArray((len(buf),), dtype, buf)
            np_mod.unpackbits = lambda arr: _FakeArray((getattr(arr, 'size', 0) * 8,), 'uint8')
            np_mod.clip = lambda a, lo, hi: a
            np_mod.rint = lambda a: a
            np_mod.where = lambda cond, a, b: a
            np_mod.dstack = lambda seq: _FakeArray((2, 2, 4), 'float32')
            np_mod.vstack = lambda seq: _FakeArray((2, 2, 3), 'uint8')
            np_mod.hstack = lambda seq: _FakeArray((2, 2, 3), 'uint8')
            np_mod.broadcast_to = lambda arr, shape: _FakeArray(shape, 'float32')
            np_mod.ascontiguousarray = lambda arr: arr
            np_mod.nonzero = lambda arr: ([], [])
            np_mod.median = lambda arr: 0.5
            np_mod.abs = lambda arr: arr
            sys.modules['numpy'] = np_mod

    if 'cv2' not in sys.modules:
        try:
            import cv2  # noqa: F401
        except ImportError:
            cv2_mod = types.ModuleType('cv2')
            cv2_mod.IMREAD_COLOR = 1
            cv2_mod.INTER_AREA = 3
            cv2_mod.INTER_LINEAR = 1
            cv2_mod.INTER_CUBIC = 2
            cv2_mod.BORDER_REFLECT = 2
            cv2_mod.BORDER_CONSTANT = 0
            cv2_mod.LINE_AA = 16
            cv2_mod.FONT_HERSHEY_SIMPLEX = 0
            cv2_mod.imread = lambda *a, **kw: None
            cv2_mod.resize = lambda src, dsize, **kw: sys.modules['numpy'].zeros((dsize[1], dsize[0], 3), 'float32')
            cv2_mod.GaussianBlur = lambda src, *a, **kw: src
            cv2_mod.rectangle = lambda *a, **kw: None
            cv2_mod.circle = lambda *a, **kw: None
            cv2_mod.ellipse = lambda *a, **kw: None
            cv2_mod.fillPoly = lambda *a, **kw: None
            cv2_mod.polylines = lambda *a, **kw: None
            cv2_mod.putText = lambda *a, **kw: None
            cv2_mod.imwrite = lambda *a, **kw: True
            sys.modules['cv2'] = cv2_mod

    if 'lighting' not in sys.modules:
        lighting_mod = types.ModuleType('lighting')
        lighting_mod.WORK = 256
        lighting_mod._face = lambda img, frame: (0.5, 0.3, 0.2, 0.2)
        lighting_mod._person = lambda face, h, w: sys.modules['numpy'].zeros((h, w), 'float32')
        lighting_mod._refine = lambda img, m, w, h, frame: m
        sys.modules['lighting'] = lighting_mod


_install_stubs_if_missing()

for p in (str(PIPELINE_DIR), str(SHARED_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import qa  # noqa: E402
import signature  # noqa: E402
import signature_kit  # noqa: E402


class QaHardeningTests(unittest.TestCase):
    def test_probe_handles_malformed_ffprobe_and_zero_fps(self):
        with mock.patch.object(qa, 'run', return_value=subprocess.CompletedProcess(['ffprobe'], 0, stdout='not-json', stderr='')):
            res = qa.probe('fake.mp4')
            self.assertEqual(res, {'w': 0, 'h': 0, 'fps': 0.0, 'dur': 0.0, 'audio': False})

        bad_payload = json.dumps({
            'streams': [{'codec_type': 'video', 'width': None, 'height': 'bad', 'r_frame_rate': '0/0'}],
            'format': {'duration': 'NaN'},
        })
        with mock.patch.object(qa, 'run', return_value=subprocess.CompletedProcess(['ffprobe'], 0, stdout=bad_payload, stderr='')):
            res = qa.probe('fake.mp4')
            self.assertEqual(res['w'], 0)
            self.assertEqual(res['h'], 0)
            self.assertEqual(res['fps'], 0.0)
            self.assertEqual(res['dur'], 0.0)

        with mock.patch.object(qa, 'run', return_value=subprocess.CompletedProcess(['ffprobe'], 1, stdout='', stderr='boom')):
            res = qa.probe('missing.mp4')
            self.assertEqual(res['w'], 0)

    def test_zero_division_and_empty_inputs_do_not_crash(self):
        self.assertEqual(qa.area(None), 0)
        self.assertEqual(qa.area([0, 0]), 0)
        self.assertEqual(qa.overlap(None, [0, 0, 10, 10]), 0)

        issues, info = [], {}
        qa.check_format({'w': 0, 'h': 0, 'fps': 0.0, 'dur': 0.0, 'audio': False}, issues)
        self.assertTrue(any(i['check'] == 'format' and i['level'] == qa.FAIL for i in issues))

        lay_zero_fps = {'W': 1080, 'H': 1920, 'fps': 0, 'captions': True, 'words': [('hi', 0.1, 0.5)], 'frames': []}
        qa.check_sync(lay_zero_fps, issues, info)
        qa.check_readability(lay_zero_fps, issues)
        qa.check_heard('video.mp4', '.', lay_zero_fps, issues, info)

        self.assertEqual(qa.caption_background('video.mp4', {'w': 0, 'h': 0}, {'fps': 30}, [0.5]), {})
        self.assertIsNone(qa._still('video.mp4', 0.0, 0, 0))
        self.assertIsNone(qa.sheet('video.mp4', {'w': 0, 'h': 0, 'dur': 0.0}, None, [], 'out.png'))

    def test_corrupt_json_and_missing_words_in_transcribe_and_mix(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            out_dir = root / 'out'
            out_dir.mkdir()
            video = out_dir / 'cut.mp4'
            video.write_bytes(b'video')
            (root / 'storyboard.json').write_text('{corrupt', encoding='utf-8')
            issues = []
            qa.check_mix(str(out_dir), str(video), issues)
            self.assertTrue(any(i['check'] == 'mix' and i['level'] == qa.FAIL for i in issues))

            heard_cache = out_dir / 'heard.json'
            heard_cache.write_text(json.dumps({'not_words': []}), encoding='utf-8')
            os.utime(heard_cache, (video.stat().st_atime + 10, video.stat().st_mtime + 10))
            with mock.patch.object(qa, 'run', return_value=subprocess.CompletedProcess(['ffmpeg'], 1, stdout='', stderr='')):
                self.assertIsNone(qa.transcribe(str(video), str(out_dir)))


class SignatureHardeningTests(unittest.TestCase):
    def test_rgb_and_secs_handle_malformed_inputs(self):
        fb = (10, 20, 30)
        self.assertEqual(signature.rgb(None, fb), fb)
        self.assertEqual(signature.rgb('#xyz', fb), fb)
        self.assertEqual(signature.rgb('12345', fb), fb)
        self.assertEqual(signature.rgb([1, 2], fb), fb)
        self.assertEqual(signature.rgb(['bad', 0, 0], fb), fb)
        self.assertEqual(signature.rgb([float('nan'), 0, 0], fb), fb)
        self.assertEqual(signature.rgb('#f0a', fb), (255, 0, 170))
        self.assertEqual(signature.rgb([300, -10, 128], fb), (255, 0, 128))

        self.assertAlmostEqual(signature._secs(None, 2.0), 2.0)
        self.assertAlmostEqual(signature._secs({'seconds': None}, 2.0), 2.0)
        self.assertAlmostEqual(signature._secs({'seconds': 'bad'}, 2.0), 2.0)
        self.assertAlmostEqual(signature._secs({'seconds': float('nan')}, 2.0), 2.0)
        self.assertAlmostEqual(signature._secs({'seconds': float('inf')}, 2.0), 2.0)
        self.assertAlmostEqual(signature._secs({'seconds': -5}, 2.0), 0.05)

    def test_glyphs_and_kglyphs_handle_ffmpeg_failures_and_truncated_buffers(self):
        signature._glyphs.cache_clear()
        signature_kit._kglyphs.cache_clear()

        self.assertEqual(signature._glyphs('', 'Inter-Bold.ttf', 24, 0).shape[0] > 0, True)
        self.assertEqual(signature_kit._kglyphs('', 'Inter-Bold.ttf', 24).shape[1], 2)

        with mock.patch.object(signature.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, 'ffmpeg')):
            g = signature._glyphs('hello', 'Inter-Bold.ttf', 24, 0)
            self.assertEqual(g.ndim, 2)

        with mock.patch('subprocess.run', return_value=subprocess.CompletedProcess(['ffmpeg'], 0, stdout=b'\x00\x01', stderr=b'')):
            kg = signature_kit._kglyphs('truncated', 'Inter-Bold.ttf', 24)
            self.assertEqual(kg.shape[1], 2)

    def test_place_put_media_still_and_crop_bounds(self):
        np = sys.modules['numpy']
        canvas = np.zeros((100, 100, 3), 'float32')
        empty = np.zeros((0, 0, 4), 'float32')
        signature.place(canvas, empty, 50, 50)
        signature.place(canvas, np.zeros((10, 10, 4), 'float32'), float('nan'), 50)
        signature_kit.put(canvas, empty, 10, 10)
        signature_kit.put(canvas, np.zeros((10, 10, 4), 'float32'), float('inf'), 10)

        with tempfile.TemporaryDirectory() as tmp:
            evil_path = os.path.join(tmp, 'sub', '..', 'clip.mp4')
            self.assertEqual(signature_kit._media({'clips': [evil_path]}), [])
            self.assertEqual(signature_kit._still(os.path.join(tmp, 'missing.mp4'), float('nan')).shape[:2], (signature.RF_BH, signature.RF_BW))
            self.assertEqual(signature_kit._crop(None, 0, 0, float('nan')).shape[:2], (1, 1))


if __name__ == '__main__':
    unittest.main()
