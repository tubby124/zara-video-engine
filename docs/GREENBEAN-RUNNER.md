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
Headless LaunchAgents cannot prompt for a locked macOS Keychain, so store both keys and the round-robin business list in `~/.config/zara/runner.env` (`chmod 600`, never committed or printed):
```sh
mkdir -p ~/.config/zara
cat > ~/.config/zara/runner.env <<'EOF'
ELEVENLABS_API_KEY=<paste-your-elevenlabs-key>
ZARA_RUNNER_TOKEN=<paste-your-zara-workspace-api-key>
# Comma-separated round-robin list: Earth Doesn't Apply, Real Estate, AISA, True Color
ZARA_RUNNER_BUSINESS_IDS=a9f33c31-19e9-49f2-8481-8f78509f0a06,3a08be3b-9e34-4c10-ab4b-a79ddbc2b544,e243557e-04e2-4628-b1f2-d17c82224804,0632851b-82ab-458c-9f71-d1d0b41d78f1
EOF
chmod 600 ~/.config/zara/runner.env
```
`ZARA_RUNNER_BUSINESS_ID` remains supported as a single-business fallback when `ZARA_RUNNER_BUSINESS_IDS` is unset.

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
