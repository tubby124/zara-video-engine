# Green Bean 24/7 Render Runner Setup

Green Bean (`ssh greenbean`) is the always-online Apple Silicon render node for Zara Studio (`zara-video-engine`). It pulls approved storyboard jobs from Zara Studio, runs ElevenLabs/Kokoro + Chrome CDP + FFmpeg locally, and uploads finished MP4s, covers, and contact sheets back to Zara Drafts.

## 1. Sync & Verify Toolchain on Green Bean
```sh
mkdir -p ~/projects ~/Library/Logs/zara-video-runner ~/.config/zara
cd ~/projects/zara-video-engine
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
npm run doctor
npm test
```

## 2. Store Secrets in `chmod 600 ~/.config/zara/runner.env` (Headless-Safe)
Headless LaunchAgents cannot prompt for a locked macOS Keychain, so store both keys in `~/.config/zara/runner.env` (`chmod 600`, never committed or printed):
```sh
mkdir -p ~/.config/zara
cat > ~/.config/zara/runner.env <<'EOF'
ELEVENLABS_API_KEY=<paste-your-elevenlabs-key>
ZARA_RUNNER_TOKEN=<paste-your-zara-workspace-api-key>
EOF
chmod 600 ~/.config/zara/runner.env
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
