# Blackbox design specification

## Idea

This is a flight recorder. Time is the interface. The one memorable element is the tape: a strip of recorded time. Everything else stays quiet.

Someone who has just been told "it's down" should know what is broken, since when, and what changed within five seconds, without scrolling.

## Principles

| Principle   | What it means here                                           |
| ----------- | ------------------------------------------------------------ |
| Clarity     | State is written in words first; colour supports it          |
| Deference   | No decoration competes with the telemetry tape               |
| Hierarchy   | One primary thing per screen                                 |
| Consistency | One shared 1120 px alignment axis across header and screens  |
| Calm        | A healthy system looks almost plain, so a problem stands out |

## Typography

- **UI and headlines**: `Instrument Sans` (`Instrument Sans Variable` with the `wdth` width axis imported).
- **Monospace (`IBM Plex Mono`)**: used only for URLs, commit SHAs, times, and latencies.
- **Scale**: `13 px`, `15 px`, `18 px`, `24 px`, `40 px`. Weights `400`, `500`, `600`. No all caps.
- **Headline (`40 px`)**: `40/44`, weight `600`, `font-stretch: 85%`.
- **Numbers**: `font-variant-numeric: tabular-nums` for every metric and time.

## Colour tokens

Contrast was computed for text colours on both surfaces; all exceed 4.5:1.

| Token              | Light     | Dark      |
| ------------------ | --------- | --------- |
| `--bg`             | `#EEF0F2` | `#14181D` |
| `--surface`        | `#FFFFFF` | `#1C2229` |
| `--text`           | `#15191E` | `#E8ECF0` |
| `--text-secondary` | `#515A66` | `#A3ADB8` |
| `--recorder`       | `#B23C00` | `#FF7A33` |
| `--ok`             | `#17703A` | `#3FCF77` |
| `--warn`           | `#7A4E00` | `#F2B233` |
| `--down`           | `#B3121B` | `#FF6B6F` |

- `--recorder` is flight-recorder orange. Use it **only** for the logo mark and the replay playhead.
- Primary buttons use `--text` background with `--bg` text.
- Links are underlined text, not blue.
- Green (`--ok`), amber (`--warn`), and red (`--down`) mean status only, always paired with a word or shape.

## Layout

- One container (`max-width: 1120px`), left aligned, shared by header and every page.
- Radii: `6 px` controls, `10 px` panels. No shadows.
- Panels only where content is a group; headings sit on the page.
- Space scale: `4`, `8`, `16`, `24`, `32`, `48` px.

## Screens

### Overview

```text
[mark] Blackbox                Live   How to use   theme   [Add service]
───────────────────────────────────────────────────────────────────────
Checkout API has been down for 4 min.
1 of 3 services affected. Suspect deploy a1f9c3e, 2 min before.

                         -30m            -20m            -10m        now
● Checkout API   timeout ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮◆▮▮███████████
✓ Auth API        128 ms ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮

Incidents
Today 11:42    Checkout API    timeout    ongoing
```

- Header includes a collapsible `How to use` control that opens a plain workflow panel (`Add service`, live tape + failure rules, CI deploy webhooks, Replay keyboard shortcuts) without adding clutter when closed.

- All service rows share one time axis so simultaneous failures line up vertically.
- One tick per check: tick height shows latency, failed check is a full-height red block, deploy is a diamond showing its SHA on hover and focus, missing data is blank (never zero).
- Uses `/checks` and `/deploys` for the last 30 minutes, then appends live SSE events.
- Healthy headline: `"All N services are operational."` with no box around it.
- Entire row links to the service; each tape provides a text summary for screen readers.
- Under `640 px`: name and status on one line, tape below showing the last 10 minutes.

### Incident

```text
‹ Checkout API
Down for 4 min 12 s
Started 11:42:08, detected 11:42:28, HTTP 500

[ large tape with playhead, scrubber directly under it, same axis ]
[▶] 1×

Suspect deploy (7 of 12 columns)      | Event log (5 of 12 columns)
a1f9c3e  switch payment client        | 11:40:02  deploy
R. Kumar, 2 min before failure        | 11:42:08  first failure
```

- Tape, chart, and scrubber use identical left and right edges.
- Current event highlights as the `--recorder` playhead moves.

### Service

- State sentence, time range control, full-width latency chart, and incidents list.
- Settings and delete live behind an `"Edit service"` button.

### Add and Edit service

- Two columns at `900 px` and above: form (`max-width: 520px`) on the left, live updating plain summary on the right (no section descriptions).
- All fields and submit CTA fit cleanly at `1440×900` with native number spinners removed.

## Status marks

Shape, word, and colour together: `✓` Healthy, `!` Failing, `●` Down, `–` Waiting for first check. Drawn as SVG icons paired with text.

## States and wording

| Where          | State       | Copy                                                                    |
| -------------- | ----------- | ----------------------------------------------------------------------- |
| Overview       | empty       | "No services yet. Add a URL to start recording." + Add service          |
| Overview       | all well    | "All 4 services are operational."                                       |
| Any            | loading     | Skeleton with the final layout, only after 300 ms                       |
| Any            | error       | "Couldn't load services. Check that the server is running." + Try again |
| Live link lost | banner      | "Live updates paused. Reconnecting…"                                    |
| Incident       | no deploy   | "No deploys recorded in the 30 minutes before this failure."            |
| Form           | invalid URL | "Enter a full address, such as https://api.example.com/health"          |

Rules: sentence case; buttons are verb + noun; errors say what happened and what to do; times are relative in lists and exact on incident pages.

## Interaction

- Forms validate on blur and submit, preserve entered values, and focus the first error.
- Submit buttons disable while saving.
- Live updates change values in place; rows never reorder under the pointer.
- Replay: `Space` plays or pauses, arrows step events, `Home` and `End` jump; slider announces time and state.
- Changes announce politely with `aria-live` when a service changes state.

## Motion

Only one animation: a new tick slides onto the tape (`200 ms`). Disabled with `prefers-reduced-motion`. No entrance animations, no hover lift, no pulsing.

## Charts

Hand-written SVG charts and tapes with labelled time axes, failed checks as explicit markers (never zero latency), deploy diamond markers, and screen-reader accessible text summaries/lists.

## Banned

Gradients, glows, glass, shadows, stripe-on-card accents, pill badges, emoji, stat-card grids, all-caps labels, blue links, more than one primary button per view, placeholder or invented data.

## Review checklist

- [ ] Five-second test: a friend can say what is broken and since when
- [ ] Greyscale screenshot: status is still readable
- [ ] Whole flow with keyboard only
- [ ] `375 px` wide: no horizontal scroll
- [ ] `1440 px` and `375 px`, light and dark modes verified
- [ ] `200%` zoom stays usable
- [ ] Empty, loading, error states all verified with real server responses
