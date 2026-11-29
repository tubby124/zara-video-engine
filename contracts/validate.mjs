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

let failures = 0;

function check(label, errs, expectValid) {
  const ok = expectValid ? errs.length === 0 : errs.length > 0;
  if (ok) {
    console.log(`PASS: ${label}${expectValid ? "" : ` (rejected as expected: ${errs.join("; ")})`}`);
  } else {
    failures++;
    console.error(`FAIL: ${label}`, expectValid ? errs : "Expected rejection but passed!");
  }
}

check("platform-cover-capabilities.json", validatePlatformCapabilities(loadJson("platform-cover-capabilities.json")), true);
check("storyboard-saskatoon-faceless.json", validateStoryboard(loadJson("examples/storyboard-saskatoon-faceless.json")), true);
check("storyboard-aisa-footage.json", validateStoryboard(loadJson("examples/storyboard-aisa-footage.json")), true);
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
console.log("\nAll 9 contract checks passed.");
