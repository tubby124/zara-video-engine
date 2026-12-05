#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, rel), "utf8"));
}

const DEFAULT_BANNED_PHRASES = ["shared for fun", "ai-written lines", "claude opus 5.5"];
const REQUIRED_PLATFORMS = [
  "instagram",
  "facebook",
  "youtube",
  "linkedin",
  "pinterest",
  "tiktok",
  "x",
  "threads",
  "bluesky",
];

function validatePlatformCapabilities(caps) {
  const errors = [];
  if (!caps || typeof caps !== "object" || !caps.platforms) {
    return ["Missing top-level platforms object"];
  }
  for (const p of REQUIRED_PLATFORMS) {
    const entry = caps.platforms[p];
    if (!entry) {
      errors.push(`Missing platform capability entry for '${p}'`);
      continue;
    }
    if (!["custom_image", "timestamp_ms", "frame0_clean"].includes(entry.videoCoverMode)) {
      errors.push(`Invalid videoCoverMode for '${p}': ${entry.videoCoverMode}`);
    }
    if (entry.required !== true) {
      errors.push(`Platform '${p}' must set required: true`);
    }
  }
  return errors;
}

const VALID_MODES = ["faceless", "footage", "story", "avatar"];
const VALID_VOICE_MODELS = ["eleven_v3", "eleven_multilingual_v2", "eleven_flash_v2_5"];
const VALID_MEDIA_KINDS = ["theme", "footage", "still", "motion", "avatar"];
const VALID_MEDIA_LAYOUTS = ["full", "pip", "split_top", "split_bottom"];

function validateStoryboard(sb) {
  const errors = [];
  const required = [
    "storyboard_id",
    "business_id",
    "version",
    "hash",
    "mode",
    "platform",
    "target_platforms",
    "aspect",
    "target_seconds",
    "style_id",
    "voice",
    "footage_ids",
    "cover",
    "caption",
    "hashtags",
    "cta",
    "caption_rules",
    "scenes",
    "compliance",
  ];
  for (const k of required) {
    if (sb[k] === undefined || sb[k] === null) errors.push(`Missing required field '${k}'`);
  }
  if (typeof sb.storyboard_id !== "string" || !/^sb_[A-Za-z0-9_-]+$/.test(sb.storyboard_id)) {
    errors.push("Invalid storyboard_id");
  }
  if (typeof sb.hash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(sb.hash)) {
    errors.push("Invalid sha256 hash");
  }
  if (!VALID_MODES.includes(sb.mode)) {
    errors.push(`Invalid mode '${sb.mode}'`);
  }
  if (sb.media_approved_hash !== undefined && sb.media_approved_hash !== null) {
    if (typeof sb.media_approved_hash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(sb.media_approved_hash)) {
      errors.push("Invalid media_approved_hash");
    }
  }
  if (sb.voice && typeof sb.voice === "object") {
    if (!["kokoro", "elevenlabs"].includes(sb.voice.provider)) {
      errors.push(`Invalid voice.provider '${sb.voice.provider}'`);
    }
    if (sb.voice.model_id !== undefined && !VALID_VOICE_MODELS.includes(sb.voice.model_id)) {
      errors.push(`Invalid voice.model_id '${sb.voice.model_id}'`);
    }
    if (sb.voice.settings !== undefined) {
      const s = sb.voice.settings;
      if (!s || typeof s !== "object") {
        errors.push("voice.settings must be an object");
      } else {
        for (const k of ["stability", "similarity_boost", "style"]) {
          if (s[k] !== undefined && (typeof s[k] !== "number" || s[k] < 0 || s[k] > 1)) {
            errors.push(`voice.settings.${k} must be between 0 and 1`);
          }
        }
        if (s.speed !== undefined && (typeof s.speed !== "number" || s.speed < 0.7 || s.speed > 1.3)) {
          errors.push("voice.settings.speed must be between 0.7 and 1.3");
        }
      }
    }
  }
  if (sb.audio !== undefined && sb.audio !== null) {
    if (typeof sb.audio !== "object") {
      errors.push("audio must be an object");
    } else {
      if (sb.audio.sfx !== undefined) {
        if (!Array.isArray(sb.audio.sfx)) {
          errors.push("audio.sfx must be an array");
        } else {
          for (const item of sb.audio.sfx) {
            if (!Number.isInteger(item?.scene_n) || item.scene_n < 1) errors.push("audio.sfx[].scene_n must be integer >= 1");
            if (typeof item?.prompt !== "string" || !item.prompt.trim()) errors.push("audio.sfx[].prompt required");
          }
        }
      }
      if (sb.audio.music !== undefined && sb.audio.music !== null) {
        if (typeof sb.audio.music.prompt !== "string" || !sb.audio.music.prompt.trim()) {
          errors.push("audio.music.prompt required");
        }
        if (!Number.isInteger(sb.audio.music.length_ms) || sb.audio.music.length_ms < 3000) {
          errors.push("audio.music.length_ms must be integer >= 3000");
        }
      }
    }
  }
  if (sb.character !== undefined && sb.character !== null) {
    if (typeof sb.character !== "object" || !sb.character.name || !["fal", "heygen"].includes(sb.character.provider)) {
      errors.push("character requires name and provider (fal|heygen)");
    }
  }
  if (!Array.isArray(sb.target_platforms) || sb.target_platforms.length === 0) {
    errors.push("target_platforms must be a non-empty array");
  } else {
    for (const p of sb.target_platforms) {
      if (!REQUIRED_PLATFORMS.includes(p)) errors.push(`Unknown target_platform '${p}'`);
    }
  }
  if (!sb.cover || typeof sb.cover !== "object") {
    errors.push("Missing cover object");
  } else {
    if (!sb.cover.title || typeof sb.cover.title !== "string") errors.push("cover.title required");
    if (!["hook_card", "hero_frame", "custom_asset"].includes(sb.cover.frame_style)) {
      errors.push("Invalid cover.frame_style");
    }
    if (sb.cover.safe_zone !== "center_4x5_in_9x16") {
      errors.push("cover.safe_zone must be 'center_4x5_in_9x16'");
    }
    if (!Number.isInteger(sb.cover.timestamp_ms) || sb.cover.timestamp_ms < 0) {
      errors.push("cover.timestamp_ms must be integer >= 0");
    }
  }
  if (typeof sb.caption !== "string" || !sb.caption.trim()) {
    errors.push("caption required");
  } else {
    const lower = sb.caption.toLowerCase();
    const banList = new Set([
      ...DEFAULT_BANNED_PHRASES,
      ...(Array.isArray(sb.caption_rules?.ban_phrases)
        ? sb.caption_rules.ban_phrases.map((s) => String(s).toLowerCase())
        : []),
    ]);
    for (const phrase of banList) {
      if (lower.includes(phrase)) {
        errors.push(`Caption contains banned phrase: '${phrase}'`);
      }
    }
  }
  if (!Array.isArray(sb.scenes) || sb.scenes.length === 0) {
    errors.push("scenes must be non-empty array");
  } else {
    for (const sc of sb.scenes) {
      if (sc.media !== undefined && sc.media !== null) {
        if (sc.media.kind !== undefined && !VALID_MEDIA_KINDS.includes(sc.media.kind)) {
          errors.push(`scene ${sc.n} invalid media.kind '${sc.media.kind}'`);
        }
        if (sc.media.layout !== undefined && !VALID_MEDIA_LAYOUTS.includes(sc.media.layout)) {
          errors.push(`scene ${sc.n} invalid media.layout '${sc.media.layout}'`);
        }
        if (sc.media.footage_in_ms !== undefined && (!Number.isInteger(sc.media.footage_in_ms) || sc.media.footage_in_ms < 0)) {
          errors.push(`scene ${sc.n} invalid media.footage_in_ms`);
        }
        if (sc.media.footage_out_ms !== undefined && (!Number.isInteger(sc.media.footage_out_ms) || sc.media.footage_out_ms < 1)) {
          errors.push(`scene ${sc.n} invalid media.footage_out_ms`);
        }
        if (
          Number.isInteger(sc.media.footage_in_ms) &&
          Number.isInteger(sc.media.footage_out_ms) &&
          sc.media.footage_out_ms <= sc.media.footage_in_ms
        ) {
          errors.push(`scene ${sc.n} media.footage_out_ms must be > footage_in_ms`);
        }
      }
    }
  }
  return errors;
}

function validateStyleProfile(sp) {
  const errors = [];
  for (const k of ["style_id", "theme", "colors", "fonts", "captions", "grade", "safe_zones", "cover_style"]) {
    if (!sp[k]) errors.push(`Missing style field '${k}'`);
  }
  if (sp.safe_zones?.cover_center_4x5 !== true) {
    errors.push("safe_zones.cover_center_4x5 must be true");
  }
  return errors;
}

function validateRunnerComplete(rc) {
  const errors = [];
  for (const k of [
    "asset_upload_id",
    "cover_upload_id",
    "cover_timestamp_ms",
    "frame0_clean",
    "contact_sheet_upload_id",
    "duration_s",
    "bytes",
  ]) {
    if (rc[k] === undefined || rc[k] === null || rc[k] === "") {
      errors.push(`Missing required complete_request field '${k}'`);
    }
  }
  if (rc.frame0_clean !== true) errors.push("frame0_clean must be true");
  if (!Number.isInteger(rc.cover_timestamp_ms) || rc.cover_timestamp_ms < 0) {
    errors.push("cover_timestamp_ms must be integer >= 0");
  }
  if (typeof rc.duration_s !== "number" || rc.duration_s <= 0) errors.push("duration_s must be > 0");
  if (!Number.isInteger(rc.bytes) || rc.bytes <= 0) errors.push("bytes must be integer > 0");
  return errors;
}

function validateContentHarness(ch) {
  const errors = [];
  const required = [
    "schema_version",
    "harness_id",
    "business_niche",
    "markets",
    "audiences",
    "voice_rules",
    "banned_phrases",
    "brokerage_or_footer",
    "winning_formats",
    "hook_formulas",
    "cta_keywords",
    "pain_points",
  ];
  for (const k of required) {
    if (ch[k] === undefined || ch[k] === null) errors.push(`Missing harness field '${k}'`);
  }
  if (ch.schema_version !== "1.0") errors.push("schema_version must be '1.0'");
  if (!Array.isArray(ch.pain_points) || ch.pain_points.length === 0) {
    errors.push("pain_points must be non-empty array");
  } else {
    for (const pp of ch.pain_points) {
      if (!pp.id || !pp.pain) errors.push("pain_point missing id or pain");
      if (!Array.isArray(pp.hook_lines) || pp.hook_lines.length === 0) errors.push(`pain_point ${pp.id} missing hook_lines`);
      if (!Array.isArray(pp.beats) || pp.beats.length === 0) errors.push(`pain_point ${pp.id} missing beats`);
      const text = `${pp.pain} ${(pp.hook_lines || []).join(" ")} ${(pp.beats || []).join(" ")}`.toLowerCase();
      for (const phrase of DEFAULT_BANNED_PHRASES) {
        if (text.includes(phrase)) errors.push(`pain_point ${pp.id} contains banned phrase '${phrase}'`);
      }
    }
  }
  return errors;
}

let passed = 0;
let failures = 0;

function check(label, errs, expectValid) {
  const ok = expectValid ? errs.length === 0 : errs.length > 0;
  if (ok) {
    passed++;
    console.log(`PASS: ${label}${expectValid ? "" : ` (rejected as expected: ${errs.join("; ")})`}`);
  } else {
    failures++;
    console.error(`FAIL: ${label}`, expectValid ? errs : "Expected rejection but passed!");
  }
}

check("platform-cover-capabilities.json", validatePlatformCapabilities(loadJson("platform-cover-capabilities.json")), true);
check("storyboard-saskatoon-faceless.json", validateStoryboard(loadJson("examples/storyboard-saskatoon-faceless.json")), true);
check("storyboard-aisa-footage.json", validateStoryboard(loadJson("examples/storyboard-aisa-footage.json")), true);
check("storyboard-elevenlabs-v3.json", validateStoryboard(loadJson("examples/storyboard-elevenlabs-v3.json")), true);
check("style-autoglass-bold.json", validateStyleProfile(loadJson("examples/style-autoglass-bold.json")), true);
check("runner-complete.json", validateRunnerComplete(loadJson("examples/runner-complete.json")), true);
check(
  "director/harnesses/real-estate-sk-ab.json",
  validateContentHarness(loadJson("../director/harnesses/real-estate-sk-ab.json")),
  true,
);
check(
  "director/harnesses/earth-doesnt-apply.json",
  validateContentHarness(loadJson("../director/harnesses/earth-doesnt-apply.json")),
  true,
);

check("invalid-missing-cover.json", validateStoryboard(loadJson("examples/invalid-missing-cover.json")), false);
check("invalid-banned-caption.json", validateStoryboard(loadJson("examples/invalid-banned-caption.json")), false);
check("invalid-runner-complete-no-cover.json", validateRunnerComplete(loadJson("examples/invalid-runner-complete-no-cover.json")), false);

if (failures > 0) {
  console.error(`\n${failures} validation check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${passed} contract checks passed.`);
