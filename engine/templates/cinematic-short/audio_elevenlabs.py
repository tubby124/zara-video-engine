# Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
"""Generate cinematic-short voice lines, sound effects and music from a short.json plan."""
import argparse
import base64
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'pipeline'))
from voice_elevenlabs import API, api_key, words_from_alignment

REVERB = {'hall': 'aecho=0.8:0.88:45:0.25', 'cathedral': 'aecho=0.8:0.9:70|120:0.35|0.25'}


def request(path, body=None, accept='application/json'):
    data = json.dumps(body).encode() if body is not None else None
    base = os.environ.get('ELEVENLABS_API_BASE', API).rstrip('/')
    req = Request(base + path, data=data, headers={
        'xi-api-key': api_key(), 'Content-Type': 'application/json', 'Accept': accept})
    try:
        with urlopen(req, timeout=120) as response:
            return response.read()
    except HTTPError as exc:
        if path != '/music':
            raise
        with exc:
            detail = exc.read().decode(errors='replace')
        detail = detail.replace(req.get_header('Xi-api-key'), '[redacted]')
        raise ValueError(f'/v1/music HTTP {exc.code}: {detail}') from None


def save_json(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode='w') as tmp:
        json.dump(value, tmp, indent=2)
        tmp.write('\n')
    os.replace(tmp.name, path)


def cached(path, inputs, generate):
    digest = hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()
    if path.exists():
        old = json.loads(path.read_text())
        if old['hash'] == digest:
            return old['result']
    result = generate()
    save_json(path, {'hash': digest, 'result': result})
    return result


def voice_for(voices, frame_id, speaker):
    entries = [(key.casefold(), v) for key, v in voices.items()
               if isinstance(v, dict) and v.get('voice_id')]
    for key, voice in entries:
        if frame_id in voice.get('lines', []):
            return voice
    for key, voice in entries:
        if key == speaker.casefold():
            return voice
    for key, voice in entries:
        if speaker.casefold() in key.split('_'):
            return voice
    if entries:
        return entries[0][1]
    raise ValueError(f'{frame_id}: add a voice_id in audio_plan.voices for {speaker}')


def number(value, low=0, high=math.inf):
    value = float(value)
    if not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f'expected a number between {low} and {high}, got {value}')
    return value


def plan(doc):
    audio = doc.get('audio_plan') or {}
    board = doc['storyboard']
    frames = board['frames']
    lines, effects, ids = [], [], set()
    for index, frame in enumerate(frames):
        text = (frame.get('line') or '').strip()
        if not text:
            continue
        fid = str(frame['id'])
        if not fid or Path(fid).name != fid or fid in ids or fid in ('.', '..'):
            raise ValueError(f'invalid or duplicate voiced frame id {fid!r}')
        ids.add(fid)
        speaker = frame.get('speaker') or 'Narrator'
        v = voice_for(audio.get('voices', {}), frame['id'], speaker)
        pitch = number(v.get('pitch', 1))
        reverb = v.get('reverb')
        if pitch <= 0 or (reverb and reverb not in REVERB):
            raise ValueError(f'{fid}: pitch must be positive and reverb must be hall or cathedral')
        body = {'text': text, 'model_id': v.get('model_id', audio.get('model_id', 'eleven_v3')),
                'voice_settings': {'stability': number(v.get('stability', 0.5), high=1),
                                   'similarity_boost': number(v.get('similarity', 0.8), high=1),
                                   'style': number(v.get('style', 0), high=1)}}
        t = frame.get('t', frame.get('start'))
        if t is None:
            t = index * number(board['runtime']) / len(frames)
        lines.append((fid, speaker, v['voice_id'], body, number(t), pitch, reverb))
    for item in audio.get('sfx', []):
        cue = item if isinstance(item, str) else item['cue']
        if not cue.strip():
            raise ValueError('empty SFX cue')
        effects.append((cue, number(item.get('t', 0) if isinstance(item, dict) else 0)))
    return lines, effects


def speech(voice_id, body):
    path = f'/text-to-speech/{quote(voice_id, safe="")}/with-timestamps?output_format=mp3_44100_192'
    try:
        response = request(path, body)
    except HTTPError as exc:
        if body['model_id'] != 'eleven_v3' or exc.code not in (400, 422):
            raise
        body = {**body, 'model_id': 'eleven_multilingual_v2'}
        response = request(path, body)
    return {'model_used': body['model_id'], 'response': json.loads(response)}


def music_plan(audio):
    spec = audio.get('music')
    if spec is None:
        return None
    if not isinstance(spec, dict):
        raise ValueError('audio_plan.music must be an object')
    prompt = spec.get('prompt') or spec.get('style')
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError('audio_plan.music needs a prompt or style')
    length = spec.get('length_ms', 42000)
    if type(length) is not int or length <= 0:
        raise ValueError('audio_plan.music.length_ms must be a positive integer')
    mix = {'duck_db': number(spec.get('duck_db', -8), low=-math.inf)}
    if ('swell_at' in spec) != ('swell_in_file' in spec):
        raise ValueError('set both swell_at and swell_in_file')
    for key in ('swell_at', 'swell_in_file'):
        if key in spec:
            mix[key] = number(spec[key])
    return {'prompt': prompt, 'music_length_ms': length, 'model_id': 'music_v1'}, mix


def wav(path, audio, filters=(), channels=1):
    command = ['ffmpeg', '-v', 'error', '-y', '-i', 'pipe:0']
    if filters:
        command += ['-af', ','.join(filters)]
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        converted = Path(tmp) / 'converted.wav'
        subprocess.run(command + ['-ar', '44100', '-ac', str(channels), str(converted)], input=audio, check=True)
        converted.replace(path)


def generate(out, lines, effects, music, make_music):
    timings, manifest = {}, {'vo': [], 'sfx': []}
    for fid, speaker, vid, body, t, pitch, reverb in lines:
        folder = out / 'vo'
        folder.mkdir(exist_ok=True)
        raw = cached(folder / f'{fid}.raw.json', [vid, body], lambda: speech(vid, body))
        response = raw['response']
        filters = []
        if pitch != 1:
            filters.extend([f'asetrate=44100*{pitch}', 'aresample=44100', f'atempo={1/pitch}'])
        if reverb:
            filters.append(REVERB[reverb])
        path = folder / f'{fid}.wav'
        wav(path, base64.b64decode(response['audio_base64']), filters)
        duration = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                            '-of', 'csv=p=0', str(path)], text=True)
        words = words_from_alignment(response.get('alignment') or response['normalized_alignment'])
        for word in words:
            for key in ('start', 'end'):
                word[key] = round(word[key] / pitch, 3)
        timings[fid] = dict(file=str(path), speaker=speaker, text=body['text'], model_used=raw['model_used'],
                            duration=float(duration), words=words)
        manifest['vo'].append(dict(file=str(path), t=t))
    for index, (cue, t) in enumerate(effects, 1):
        folder = out / 'sfx'
        folder.mkdir(exist_ok=True)
        path = folder / f'sfx_{index:02}.wav'
        body = {'text': cue, 'duration_seconds': 2.5}
        encoded = cached(path.with_suffix('.raw.json'), body, lambda: base64.b64encode(
            request('/sound-generation', body, 'audio/mpeg')).decode())
        wav(path, base64.b64decode(encoded))
        manifest['sfx'].append(dict(file=str(path), t=t))
    music_path = out / 'music.wav'
    if make_music:
        body, _ = music
        encoded = cached(out / 'music.raw.json', body, lambda: base64.b64encode(
            request('/music', body, 'audio/mpeg')).decode())
        wav(music_path, base64.b64decode(encoded), channels=2)
    if music_path.is_file():
        manifest['music'] = {'file': music_path.name, **(music[1] if music else {'duck_db': -8})}
    save_json(out / 'vo_timings.json', timings)
    save_json(out / 'audio_manifest.json', manifest)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('short', nargs='?', type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--sfx', action='store_true')
    parser.add_argument('--music', action='store_true')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dry-run', action='store_true')
    mode.add_argument('--list-voices', action='store_true')
    args = parser.parse_args(argv)
    try:
        if args.list_voices:
            for voice in json.loads(request('/voices'))['voices']:
                print(voice['voice_id'], voice['name'])
            return 0
        if not args.short or not args.out:
            parser.error('short.json and --out are required')
        doc = json.loads(args.short.read_text())
        approvals = doc.get('approvals')
        script = approvals.get('script') if isinstance(approvals, dict) else None
        if not args.dry_run and not (isinstance(script, dict) and all(
                isinstance(script.get(k), str) and script[k].strip() for k in ('by', 'at', 'ref'))):
            raise ValueError('Recording costs credits. Record approvals.script with non-empty by, at and ref first.')
        lines, effects = plan(doc)
        music = music_plan(doc.get('audio_plan') or {})
        if args.music and music is None:
            raise ValueError('--music requires audio_plan.music')
        if args.dry_run:
            for fid, speaker, vid, body, t, _, _ in lines:
                print(f"{t:g}s {fid} {speaker} [{vid}]: {body['text']}")
            print(f"{sum(len(line[3]['text']) for line in lines)} VO characters")
            for cue, t in effects:
                print(f'{t:g}s SFX: {cue}')
            if music:
                body, _ = music
                print(f"Music ({body['music_length_ms']} ms): {body['prompt']}")
            return 0
        out = args.out.resolve()
        out.mkdir(parents=True, exist_ok=True)
        import fcntl
        with (out / '.audio.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            generate(out, lines, effects if args.sfx else [], music, args.music)
        return 0
    except (OSError, URLError, ValueError, TypeError, KeyError, subprocess.CalledProcessError) as exc:
        print(f'Audio generation failed: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
