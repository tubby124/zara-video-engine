# Green Bean 24/7 Render Runner Setup

Green Bean (`ssh greenbean`) is the always-online Apple Silicon render node for Zara Studio (`zara-video-engine`). It pulls approved storyboard jobs from Zara Studio, runs ElevenLabs/Kokoro + Chrome CDP + FFmpeg locally, and uploads finished MP4s, covers, and contact sheets back to Zara Drafts.

## 1. Clone & Verify Toolchain on Green Bean
```sh
mkdir -p ~/projects ~/Library/Logs/zara-video-runner
git clone git@github.com:tubby124/zara-video-engine.git ~/projects/zara-video-engine
cd ~/projects/zara-video-engine
npm run doctor
npm test
```

## 2. Store Secrets in macOS Keychain (Never in `.env` or Plist)
Run these interactively on Green Bean (never paste keys in chat):
```sh
security add-generic-password -U -a hasan -s elevenlabs-api -w
security add-generic-password -U -a hasan -s zara-runner-token -w
```
Verify presence without printing values:
```sh
security find-generic-password -s elevenlabs-api >/dev/null && echo "elevenlabs OK"
security find-generic-password -s zara-runner-token >/dev/null && echo "runner token OK"
```

## 3. Install & Start the 24/7 LaunchAgent
```sh
cp ~/projects/zara-video-engine/runner/launchd/ca.hasansharif.zara-video-runner.plist.example \
   ~/Library/LaunchAgents/ca.hasansharif.zara-video-runner.plist
launchctl load -w ~/Library/LaunchAgents/ca.hasansharif.zara-video-runner.plist
```

## 4. Check Status & Logs
```sh
launchctl list | grep zara-video-runner
tail -f ~/Library/Logs/zara-video-runner/stdout.log ~/Library/Logs/zara-video-runner/stderr.log
```
