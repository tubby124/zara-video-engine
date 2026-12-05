# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Offline provider fixtures, with real ffmpeg conversion and ffprobe measurement."""
import base64
import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import wave

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_elevenlabs as audio
import voice_elevenlabs as shared


class AudioTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.file = self.root / 'short.json'
        self.out = self.root / 'audio'
        self.doc = {
            'approvals': {'script': dict(by='Tester', at='today', ref='offline fixture')},
            'storyboard': {'frames': [dict(id='F1', line='Go', t=2)]},
            'audio_plan': {'voices': {'Narrator': dict(voice_id='A', pitch=0.8, reverb='hall')},
                           'sfx': [dict(cue='bell', t=3)]}}
        self.request = audio.request
        self.network = self.enter_mock(patch.object(audio, 'request', side_effect=AssertionError('unexpected API call')))

    def enter_mock(self, mock):
        self.addCleanup(mock.stop)
        return mock.start()

    def run_cli(self, *args):
        self.file.write_text(json.dumps(self.doc))
        return audio.main([str(self.file), '--out', str(self.out), *args])

    def test_refuses_unapproved_spend(self):
        for invalid in (None, True, {}, dict(by='Tester', at=' ', ref='test'), dict(by=None, at='now', ref='test')):
            self.doc['approvals']['script'] = invalid
            with contextlib.redirect_stderr(io.StringIO()) as output:
                self.assertEqual(self.run_cli('--sfx'), 1)
            self.assertIn('approvals.script', output.getvalue())
        self.assertFalse(self.out.exists())
        self.network.assert_not_called()

    def test_preview_and_list(self):
        self.doc.pop('approvals')
        self.doc['audio_plan']['music'] = {'style': 'Low strings'}
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(self.run_cli('--dry-run'), 0)
        for needle in ('Narrator [A]: Go', '2 VO characters', '3s SFX: bell', 'Music (42000 ms): Low strings'):
            self.assertIn(needle, output.getvalue())
        self.network.assert_not_called()
        self.network.side_effect = None
        self.network.return_value = b'{"voices":[{"name":"Voice A","voice_id":"A"}]}'
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(audio.main(['--list-voices']), 0)
        self.network.assert_called_once_with('/voices')
        self.assertIn('A Voice A', output.getvalue())

    def test_keychain_precedence(self):
        with patch.dict(shared.os.environ, {'ELEVENLABS_API_KEY': ' '}), patch.object(shared, 'ROOT', self.root), \
                patch.object(shared.sys, 'platform', 'darwin'), patch.object(shared.subprocess, 'run') as run:
            run.return_value.returncode = 0
            run.return_value.stdout = '  fixture-key\n'
            self.assertEqual(audio.api_key(), 'fixture-key')
            run.assert_called_once_with(['security', 'find-generic-password', '-s', 'elevenlabs-api', '-w'],
                                        capture_output=True, text=True)
            (self.root / '.env.local').write_text('ELEVENLABS_API_KEY=file-key')
            self.assertEqual(audio.api_key(), 'file-key')
            shared.os.environ['ELEVENLABS_API_KEY'] = 'env-key'
            self.assertEqual(audio.api_key(), 'env-key')
            self.assertEqual(run.call_count, 1)

    def test_casting(self):
        voices = dict(meta=None, court=dict(voice_id='C'), narrator_courier=dict(voice_id='N', lines=['F2']))
        for frame, speaker, vid in [('F1', 'Court', 'C'), ('F2', 'Court', 'N'), ('F3', 'Courier', 'N'),
                                    ('F4', 'Narrator', 'N'), ('F5', 'Other', 'C')]:
            self.assertEqual(audio.voice_for(voices, frame, speaker)['voice_id'], vid)

    def http_error(self, code):
        error = HTTPError('', code, '', {}, io.BytesIO())
        self.addCleanup(error.close)
        return error

    def wav_bytes(self):
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as wav:
            wav.setparams((1, 2, 44100, 0, 'NONE', ''))
            wav.writeframes(bytes(44100))
        return buf.getvalue()

    def test_music_request_cache_and_mix(self):
        self.doc['storyboard']['frames'] = []
        spec = {'style': 'Low strings', 'swell_at': 3, 'swell_in_file': 4}
        self.doc['audio_plan']['music'] = spec
        self.network.side_effect = self.request
        data = self.wav_bytes()
        with patch.object(audio, 'api_key', return_value='fixture-key'), patch.object(audio, 'urlopen') as http:
            http.return_value = io.BytesIO(data)
            self.assertEqual(self.run_cli('--music'), 0)
            req = http.call_args.args[0]
            self.assertEqual((req.get_method(), req.full_url), ('POST', 'https://api.elevenlabs.io/v1/music'))
            self.assertEqual(json.loads(req.data), dict(prompt='Low strings', music_length_ms=42000, model_id='music_v1'))
            cache = json.loads((self.out / 'music.raw.json').read_text())
            self.assertEqual(base64.b64decode(cache['result']), data)
            manifest = self.out / 'audio_manifest.json'
            self.assertEqual(json.loads(manifest.read_text())['music'],
                             dict(file='music.wav', swell_at=3, swell_in_file=4, duck_db=-8))
            path = self.out / 'music.wav'
            path.unlink()
            spec.update(swell_at=2, duck_db=-5)
            self.assertEqual(self.run_cli('--music'), 0)
            with wave.open(str(path)) as wav:
                self.assertEqual((wav.getframerate(), wav.getnchannels()), (44100, 2))
            self.assertEqual(self.run_cli(), 0)
            self.assertEqual(json.loads(manifest.read_text())['music']['duck_db'], -5)
            http.assert_called_once()
            spec.update(prompt='Brass', length_ms=8000)
            http.return_value = io.BytesIO(data)
            self.assertEqual(self.run_cli('--music'), 0)
            self.assertEqual(http.call_count, 2)
            self.assertEqual(json.loads(http.call_args.args[0].data),
                             dict(prompt='Brass', music_length_ms=8000, model_id='music_v1'))

    def test_music_http_error(self):
        self.doc['storyboard']['frames'] = []
        self.doc['audio_plan']['music'] = {'prompt': 'Low strings'}
        self.network.side_effect = self.request
        for body, expected in [(b'{"detail":"credit limit"}', '{"detail":"credit limit"}'),
                               (b'bad credential fixture-key', 'bad credential [redacted]')]:
            error = HTTPError('', 403, 'Forbidden', {}, io.BytesIO(body))
            with patch.object(audio, 'api_key', return_value='fixture-key'), \
                    patch.object(audio, 'urlopen', side_effect=error) as http, \
                    contextlib.redirect_stderr(io.StringIO()) as output:
                self.assertEqual(self.run_cli('--music'), 1)
                self.assertEqual(output.getvalue().strip(), f'Audio generation failed: /v1/music HTTP 403: {expected}')
                http.assert_called_once()
        for name in ('music.raw.json', 'music.wav', 'audio_manifest.json'):
            self.assertFalse((self.out / name).exists())

    def test_generation_fallback_cache_and_manifest(self):
        data = self.wav_bytes()
        response = json.dumps(dict(audio_base64=base64.b64encode(data).decode(), alignment={
            'characters': ['G', 'o'], 'character_start_times_seconds': [0, 0.1],
            'character_end_times_seconds': [0.1, 0.2]})).encode()
        self.network.side_effect = [self.http_error(422), response, data]
        self.assertEqual(self.run_cli('--sfx'), 0)
        first, retry, sfx = self.network.call_args_list
        self.assertEqual(first.args[0], '/text-to-speech/A/with-timestamps?output_format=mp3_44100_192')
        self.assertEqual(first.args[1]['model_id'], 'eleven_v3')
        self.assertEqual(retry.args[1]['model_id'], 'eleven_multilingual_v2')
        self.assertEqual(sfx.args[:2], ('/sound-generation', dict(text='bell', duration_seconds=2.5)))
        self.network.reset_mock()
        self.network.side_effect = AssertionError('duplicate paid request')
        self.doc['storyboard']['frames'][0]['t'] = 1.5
        self.assertEqual(self.run_cli('--sfx'), 0)
        self.network.assert_not_called()
        manifest = json.loads((self.out / 'audio_manifest.json').read_text())
        for track, name, t in [('vo', 'F1', 1.5), ('sfx', 'sfx_01', 3)]:
            path = self.out / track / (name + '.wav')
            self.assertEqual(manifest[track], [dict(file=str(path), t=t)])
            with wave.open(str(path)) as wav:
                self.assertEqual((wav.getframerate(), wav.getnchannels()), (44100, 1))
        timing = json.loads((self.out / 'vo_timings.json').read_text())['F1']
        self.assertEqual(timing['model_used'], 'eleven_multilingual_v2')
        self.assertGreater(timing['duration'], 0)
        self.assertEqual(timing['words'], [dict(text='Go', start=0, end=0.25)])
        self.doc['storyboard']['frames'][0]['line'] = 'Changed'
        self.network.side_effect = [response]
        self.assertEqual(self.run_cli('--sfx'), 0)
        self.assertEqual(self.network.call_count, 1)

    def test_other_failures_do_not_retry(self):
        for model, code in [('eleven_v3', 429), ('eleven_multilingual_v2', 400)]:
            self.network.reset_mock()
            self.network.side_effect = self.http_error(code)
            with self.assertRaises(HTTPError):
                audio.speech('A', {'model_id': model})
            self.network.assert_called_once()


if __name__ == '__main__':
    unittest.main()
