# Reusable Business Content Harnesses

The visual/render engine handles **how** a video looks (`20` styles, `1,054` coded pieces, `385` effects, `195` transitions).  
A **Content Harness** handles **what** the video says so every script starts from researched customer pain points, proven hook formulas, measured formats, and niche guardrails instead of generic AI fluff.

## Files
- `contracts/content-harness.schema.json` — strict schema for any business's content harness.
- `director/harnesses/real-estate-sk-ab.json` — Hasan Sharif Real Estate (Saskatoon & Calgary) harness built from `PAIN-POINTS.md`, `EDIT-TEARDOWN.md`, `SERIES.md`, and NotebookLM `bf5ad4ad`.

## Adding Another Business (AISA, Windshield HUB, True Color, CSA)
1. Copy `real-estate-sk-ab.json` to `<business-slug>.json` (or save it directly inside Zara Studio `#videos` → **Content Harness**).
2. Fill in `markets`, `audiences`, `voice_rules`, `banned_phrases`, `winning_formats`, `hook_formulas`, `cta_keywords`, and ranked `pain_points`.
3. Validate with `npm run validate:contracts`.
