# Blackbox design specification

## Goal

Someone who has just been told "it's down" should know what is broken, since when, and what changed within five seconds, without scrolling.

The idea behind the name: a flight recorder. Quiet, precise, factual. Time is the organising element.

## Principles

| Principle   | What it means here                                           |
| ----------- | ------------------------------------------------------------ |
| Clarity     | State is written in words first; colour supports it          |
| Deference   | No decoration competes with the data                         |
| Hierarchy   | One primary thing per screen                                 |
| Consistency | One component per job, one meaning per colour                |
| Calm        | A healthy system looks almost plain, so a problem stands out |

## Tokens

Contrast was computed for text colours on both surfaces; all exceed 4.5:1.

| Token              | Light     | Dark      |
| ------------------ | --------- | --------- |
| `--bg`             | `#F5F5F7` | `#000000` |
| `--surface`        | `#FFFFFF` | `#1C1C1E` |
| `--text`           | `#1D1D1F` | `#F5F5F7` |
| `--text-secondary` | `#636366` | `#AEAEB2` |
| `--accent`         | `#0066CC` | `#4DA3FF` |
| `--ok`             | `#1E7B34` | `#30D158` |
| `--warn`           | `#8A5300` | `#FFB340` |
| `--down`           | `#C4161C` | `#FF6961` |

Text on an accent button is white in light mode and black in dark mode.

Type: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`. Body 15/22, secondary 13/18, section 17/24 semibold, title 22/28 semibold, summary 34/41 semibold. `font-variant-numeric: tabular-nums` for every metric and time.

Space: 4, 8, 16, 24, 32, 48. Content width 960 px.

Shape: radius 10 px controls, 16 px groups. 1 px hairline separators.

Lists over cards: related rows share one grouped surface. Do not box every item.

## Screens

### Overview

```text
Blackbox                                                [Add service]

1 of 4 services is down
Checkout API has been failing for 4 min

┌──────────────────────────────────────────────────────────────────┐
│ ● Down      Checkout API    ╱╲___▁▁▁   timeout     checked 6s ago│
│ ✓ Healthy   Auth API        ▁▂▁▁▂▁▁    128 ms      checked 2s ago│
└──────────────────────────────────────────────────────────────────┘

Recent incidents
  Today 11:42   Checkout API   ongoing
```

Down services sort first. The whole row is one link.

### Incident

```text
‹ Checkout API
Down for 4 min 12 s
Started 11:42:08 · detected 11:42:28 · HTTP 500

Suspect deploy                              2 min before failure
a1f9c3e  "switch payment client"  ·  R. Kumar

Replay
[▶]  1×   11:27 ──────────────◆─────●━━━━━━━━━━━━── 11:47
                           deploy  failure
latency chart, same time axis
event list, current event highlighted
```

### Service

State and uptime for the selected range, latency chart with deploy markers, incidents, then settings. Delete sits last and asks for the service name.

## Status marks

Shape, word and colour together: ✓ Healthy, ! Failing, ● Down, – Waiting for first check. Draw as SVG icons, not text glyphs.

## States and wording

| Where          | State       | Copy                                                                    |
| -------------- | ----------- | ----------------------------------------------------------------------- |
| Overview       | empty       | "No services yet. Add a URL to start recording." + Add service          |
| Overview       | all well    | "All 4 services are operational"                                        |
| Any            | loading     | Skeleton with the final layout, only after 300 ms                       |
| Any            | error       | "Couldn't load services. Check that the server is running." + Try again |
| Live link lost | banner      | "Live updates paused. Reconnecting…"                                    |
| Incident       | no deploy   | "No deploys recorded in the 30 minutes before this failure."            |
| Form           | invalid URL | "Enter a full address, such as https://api.example.com/health"          |

Rules: sentence case; buttons are verb + noun; errors say what happened and what to do; times are relative in lists and exact on incident pages.

## Interaction

Forms validate on blur and on submit, keep entered values, and focus the first error.

Submit buttons disable while saving.

Live updates change values in place. Rows never reorder under the pointer; apply sorting when it leaves.

Replay: Space plays or pauses, arrows step events, Home and End jump. The slider announces the time and state.

Changes are announced politely with aria-live, only when a service changes state.

## Motion

150 ms for hover and press, 250 ms for state changes, ease-out. No entrance animations. Nothing pulses or loops. Honour `prefers-reduced-motion`.

## Charts

Hand-written SVG. One line, two or three gridlines, labelled axes with units. Failed checks are gaps with a marker, never zero latency. Deploys are labelled vertical markers. Provide the same data as a list for screen readers.

## Banned

Purple or blue-violet gradients, glows, glass cards, emoji icons, hero banners, stat-card grids, sidebar with one item, donut charts, fake data, "Welcome back", centred body text, more than one primary button per view.

## Review checklist

- [ ] Five-second test: a friend can say what is broken and since when
- [ ] Greyscale screenshot: status is still readable
- [ ] Whole flow with keyboard only
- [ ] 375 px wide: no horizontal scroll
- [ ] 200% zoom stays usable
- [ ] Long names and URLs truncate with the full value available
- [ ] Empty, loading, error states all seen for real
- [ ] Nothing on screen that could be removed without losing information
