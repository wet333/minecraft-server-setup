# Design Document — MCServerSetup

> Source of truth for visual and structural design decisions.
> Read it fully before making a design change. Update it after every change.

## 1. Brief

- **Subject:** a web tool that turns a pick of Modrinth mods and a few settings into a ready-to-run Docker Compose kit for a Fabric Minecraft server, plus a mods folder friends copy into Minecraft to join.
- **Audience:** the "friend-group admin": runs a server for 2–10 friends or kids on an old PC, NAS, Pi or VPS. Copies commands confidently, is not a Docker expert. Second audience: homelab tinkerers who want the env keys.
- **Primary goal:** from zero to a server friends can join in ~15 minutes, with one file and one command, without thinking about Java, loaders, dependencies or which side a mod belongs on.
- **Voice:** friendly, game-aware, precise. Plain words for errors.
- **Originality level:** 4 Original, biased toward usability (every motif must also carry information).

## 2. Color tokens

Defined once as CSS variables on `:root` in `src/index.css`, exposed to Tailwind via `@theme inline`. **Dark only:** there is no light theme and no theme switch. `color-scheme: dark` and the `color-scheme` meta keep native controls and scrollbars dark whatever the OS prefers.

**How the palette is built.** Every token comes from a role table in OKLCH, one row per role, not from pair-by-pair tweaks. Neutrals are deepslate: hue 255 at chroma 0.006–0.016, so they read as cool stone without turning blue. Lightness per role follows the Radix 12-step scale roles: app background, card, hover, border, solid, low- and high-contrast text. Each pair is then checked with both WCAG 2.x and APCA.

**Elevation:** page (`bg`) < card (`surface`, class `.card`: 2px `line` border, no shadow). Secondary buttons (`btn`) sit on the card; input fills (`raised`) and `slot` wells sink into it.

**Copper:** a bright copper with a dark label; white on an orange this light would fail contrast. Soft tints are their own opaque tokens, never the colour with alpha.

**Accent budget:** solid copper is only for actions (the one primary button per step), the current step and switches that are on. A chosen option (segmented controls, version list, run-guide tabs) uses `.btn-selected`: a `copper-soft` fill, a 2px `copper-line` edge and `ink` text. This is the same recipe as an added mod row, so "selected" looks the same everywhere and never competes with "Next".

| Token | Value | Role |
|---|---|---|
| `bg` | #0D1116 | Page |
| `surface` | #151A1F | Cards, panel, dialogs (`.card`) |
| `raised` | #101419 | Input fills (sunk slightly into the card) |
| `hover` | #242930 | Hover backgrounds (ghost buttons, tabs, active step) |
| `btn` / `btn-border` | #1F2329 / #3D434A | Secondary buttons (`.btn-secondary`): fill, quiet outline, keycap shade |
| `slot` | #070A0F | Inventory slots, segmented tracks, badges' neutral fill |
| `line` | #31363D | Card borders, dividers |
| `field` | #7A818A | Input borders, switch tracks (≥3:1) |
| `ink` / `muted` / `faint` | #EBEFF4 / #BDC3CA / #A0A5AC | Text |
| `copper` + `on-copper` | #FC9450 + #1D0F07 | Solid fill for actions and its label |
| `copper-ink` | #F2AD73 | Copper as text and links |
| `copper-line` | #D87D4C | Selection edges (≥3:1) |
| `copper-soft` | #2C1D12 | Selected fill (`.btn-selected`, added mod rows) |
| `focus` | #F7945A | Focus ring (≥3:1 on page and card) |
| `teal` / `emerald` / `gold` / `redstone` | #77D4CC / #86D797 / #F2BD68 / #FEA196 | Info, success, warning, error text |
| `*-soft` | #062A28 / #122A18 / #32230A / #3B1C19 | Notices and badges behind the text colours |
| `sig-*` + `sig-glyph` | bright set + #111317 | Tiny slot/step badges with a dark glyph |
| `chrome` | #0D1116 | Header and dock (and `theme-color`) |

Contrast floors are WCAG 2.x plus APCA:

| Element | WCAG 2.x | APCA |
|---|---|---|
| Body text (`ink`) | ≥ 4.5:1 | Lc ≥ 96 |
| Secondary text (`muted`) | ≥ 4.5:1 | Lc ≥ 69 |
| Captions (`faint`) | ≥ 4.5:1 | Lc ≥ 52 |
| Primary label | ≥ 4.5:1 | Lc 60 |
| Semantic text, on card and on its own tint | ≥ 4.5:1 | Lc ≥ 62 |
| Input borders, focus ring, selection edge | ≥ 3:1 | n/a |

Card edge vs card is about 1.45:1. axe-core reports 0 violations on every step. Squint (blur) and greyscale checks keep one focal point per screen. Colour is never the only signal: every status has an icon and words.

Why copper, not green: near-black + green is the generic "gaming/dev tool" look and is Modrinth's brand colour, which would make the tool look official. Copper is a game material, warm, and ages into teal, which gives the secondary colour a story.

## 3. Typography

| Role | Family | Weights | Usage |
|---|---|---|---|
| Display | Oxanium (variable, self-hosted) | 600 | App name, step titles, big numbers. Squared letterforms echo the pixel corners while staying easy to read; tracking -0.01em. |
| Body | Atkinson Hyperlegible Next (variable) | 400–700 | All text and controls; base 16px, line-height 1.55 |
| Mono | JetBrains Mono (variable) | 400–600 | YAML, commands, env keys |

Scale: 13 (caption) · 14 (meta) · 16 (body) · 18 · 22 · 28 · clamp(28px, 4vw, 40px) for step titles.

## 4. Spacing & layout

- Tailwind spacing scale. Container `max-w-[1320px] mx-auto px-4 sm:px-6`.
- Step content uses the full container width. A fixed **dock** sits at the bottom on every screen size (`--dock-h`): picked-mod slots (9 places on lg, 5 from 40rem, the "+N" and "add" slots included; none on phones or while the inventory is open beside them), one inventory button that is also the summary ("6 mods, 1 left out"), the docker-compose.yml toggle, and the primary "Next" button.
- **One primary button per screen.** On Export below lg it lives in the dock, always in reach; from lg on it is in the kit card, next to the EULA. Once the kit is downloaded, the primary action is the guide, and downloading again is secondary.
- Below lg only the row of steps stays at the top; the row with the name scrolls away. In a very low window (under 30rem: a phone on its side, or 400% zoom) nothing stays at the top. On phones "How to run it" and "Share" are in the menu, with words.
- The **server panel** (tabs: Inventory, docker-compose.yml) opens only on demand: on lg+ as a sticky column (`minmax(0,1fr) 420px`) sized to the viewport, where only the active tab scrolls; below lg as a sheet, where the inventory is a list with names, because nothing can be pointed at there. Closing a mod's details goes back to the sheet it came from. Never nested scrolls.
- Forms: labels on top, optional fields say "(optional)". The Server step and the mod results use two columns once the content area (container query `@4xl`, 56rem) has room, otherwise one. Breakpoints follow the content width, not the window, because the side panel can take 420px. The breakpoints that do follow the window are in rem, so that larger text gets the roomier layout.
- **Answered decisions are closed.** When the app has already chosen (the newest version), show the answer with a way to change it, not every option. The version list opens on request, or by itself when picked mods do not fit the chosen version.
- **Few questions, the rest in closed rows.** The Server step asks what only the person can answer (name, username, who joins, where it runs) and shows what the app worked out (memory, backups). Everything else sits in "World and rules" and "Advanced", closed, each with its current values in one line and "N changed". A link from Export or a warning opens the row it needs.
- **Automatic until touched.** Memory follows the mods and players, and storage follows the host, until someone changes them, a file is imported or a kit is handed out. "Set automatically" is always said, with a way out and a way back.
- **An existing server never shifts by itself.** An imported file is edited, not rebuilt: what nobody touched here stays as it was written, other services and comments included. What this page cannot see or read is listed. Replacing a setup (link, import, start over) asks first or offers Undo. Updates are shown as "old → new" before anything changes.
- **Danger is said where it is caused.** Changes that can cost a running server its world (older version, other storage, renamed volume project, removed mods) are warnings on the step that causes them and in Export, in words about the world, not about Docker. They stay after the download, until the user says that the server runs the new file ("My server runs the new file").
- **A problem comes with its way out.** Every warning has the button that ends it: change the setting back, add the mod back, choose another version, remove what cannot run. What only informs is a note: it has no button and is not counted.
- **The page asks what it cannot see.** Whether a server runs is known only from the user. When a second kit is downloaded, the guide asks "Is your server already running?" and shows no steps before the answer. It asks again until there is one, also after a reload (`doubt`). "No" is a first start with the last file, and "I never started it" ends the warnings about a server that never was.
- **An update asks only for what changed.** When the server's file stays the same and only the mods for players changed, the page, the guide and the README show one step ("Send your friends the new mods") under "What changes for your friends", and say that the server stays as it is. When friends need nothing either, a message says so and nothing opens. The same kit downloaded again changes nothing, ticks included.
- **Needed means that nobody can join without it.** Only a mod that is also on the server is needed. A players-only mod such as Sodium goes in the players folder as recommended, and the message for friends says "You can join as before".
- **Unknown is not zero.** While mods are not checked, or an imported file takes mods from another source (CurseForge, a URL), no summary says "none" or "plain Minecraft works". A port that only another container opens is not made up: the guide says which program knows it.
- Export puts the kit before the summary, so phones show the download first. How to update a running server comes above the kit only when that is the task (an imported server, or a file that waits for its confirmation), otherwise below it. Partial downloads sit under "Download separately".
- Radius: 6px with `corner-shape: notch` where supported (pixel corners), plain 6px elsewhere.
- Depth: no soft shadows on surfaces; slots and buttons use 2px pixel bevels (inset light top-left, dark bottom-right).
- `scroll-padding-top` equals the sticky header so focused fields are never hidden.

## 5. Signature element

**What:** the **Inventory**: a slot grid that holds every mod you picked, like a game inventory, next to every step. Slot badges carry meaning (players-need, warning, beta); hovering or focusing a slot opens a tooltip with version and side. The **Hotbar** stepper uses the same slot component.
**Why:** the audience reads this UI instantly (Jakob's law) and it makes the hidden state — what will be installed where — always visible.
**Where:** header hotbar (steps), the bottom dock and the on-demand server panel. Nowhere else; the rest stays quiet.

Supporting detail: the live compose preview marks changed lines with a copper gutter bar, and hovering a setting highlights its line.

**Step status:** the hotbar never marks a step as done just because it was passed. Each step says in words what is true now ("2 to fix", "1 to review", "Accept EULA", "Ready"), and only a problem gets a corner marker (`sig-redstone` error, `sig-gold` warning). On a mod slot, "players need this" wins over beta; a left-out mod fades its icon, never its marker.

## 6. Motion

Slot pop-in on add (140ms, scale .85→1), changed-line gutter fade (1.4s), one "crafted" drop into the output slot on reaching Export (once per session). All disabled under `prefers-reduced-motion` or the in-app "Reduce motion" option; nothing relies on motion to convey state.

## 7. Component conventions

- `src/components/ui/` atoms (Button, Slot, Field, Toggle, Segmented, NumberField, Dialog, Toast, Tooltip…), `layout/` (Header, Hotbar, InventoryPanel, Footer), `steps/` (one per step), `dialogs/`.
- Toasts render inside the topmost open dialog: a modal dialog covers the rest of the page and makes it inert. One with an action stays 12 s, longer texts stay longer, and pointing at it or focusing it stops the clock. A failure that needs action is also left next to its button, because a toast goes away.
- Problems are said where they are caused as well as in Export: `IssueNotice` on the Mods step, a gold line under the field on the Server step. "1 to review" in the step bar always has its text on that step.
- Messages about the server on record share one toast group: a new one takes the place of the last, whose button is no longer true.
- A guide step that was done on an earlier visit shows only its title; one that is ticked now stays open. Step titles are the keys of the saved ticks: do not rename them.
- Where a click puts another button under the pointer (Add, Next, the starters), it goes through `once`, so that a double click does not press the new one. A change of step takes the second click itself (`goTo`), and a dialog does not close with it.
- The browser's Back goes to the step before and closes what covers the page (dialogs, the phone sheet). The panel beside the page stays.
- A button with the name of a mod in it can take two lines; it never gets wider than its card.
- A button that is working is `aria-disabled`, not `disabled`, so it keeps the focus. When a button goes away with what it did, the focus moves to what replaced it.
- An accessible name contains the visible words: use content (`sr-only` for the rest). An `aria-label` on a control with text includes that text.
- Forced colours: selection and pressed states need a border or system colour there, because backgrounds are dropped (block at the end of `index.css`).
- Copy and guide content live in `src/lib/content.ts` and `src/lib/guide.ts`, not inline.
- Variants via props. Every interactive element has hover, focus-visible, pressed, selected and disabled states. Targets ≥ 24px; on phones 44px, small buttons and chips included. A link inside a sentence is the exception.

## 8. Copy voice

Sentence case. Step titles are game-aware ("Pick your world's version", "Fill your inventory", "Tune the server", "Craft your server kit"); buttons are plain verbs ("Add", "Download server kit"); errors say what happened and how to fix it, never joke. Under friendly labels, show the technical key in mono for homelab users.

One thing has one name, on the page, in the messages and in the files of the kit:

| Say | Not | For |
|---|---|---|
| docker-compose.yml | compose file | The file. "Docker Compose" is only the program. |
| admin | operator, op | Who may use commands. The key stays `OPS`. |
| players-only | client-only | A mod that runs only in the players' game |
| does not support 1.21.11 | no build, does not fit, not yet | A mod without a version for that Minecraft |
| set, keep, choose | pin, fix | Versions that do not change by themselves |
| players folder | mods folder, client folder | The folder in the kit. "Zip for friends" is the same mods on their own. |
| copy into Minecraft | paste, install | What friends do with the mods. "Paste" is only for text. |
| How to run it / Show me the steps | How to run | The guide before there is a kit / after it |
| Download the zip for friends | Only the mods for friends | The button for the friends' zip, wherever it is |

A text that names a button quotes its exact label. Numbers agree with their noun ("1 mod is", "2 mods are"), and nothing says "some" when the number is known. A message after an action says what is true now and, if there is one, the next step. Failures of other services name the service, and say whether anything changed.

## 9. Decision log

| Date | Decision | Rationale |
|---|---|---|
| 2026-10-17 | Initial MVP: zinc + emerald, Inter | Fast first version |
| 2026-10-17 | Redesign as "Composter" (later renamed), deepslate + copper, pixel display type, Inventory signature | Research (NN/g, GOV.UK, WCAG 2.2, r/admincraft, competitor review): needs a distinct identity that is not Modrinth-green, no "Minecraft"/"MC" in the primary name (Mojang guidelines), and must surface which mods go where. |
| 2026-10-17 | Light theme text colours darkened (emerald, teal, gold, redstone, copper-ink) | axe-core flagged emerald on its own tint at 4.35:1; all now ≥ 4.5:1 on tints too |
| 2026-10-17 | Fonts self-hosted, no data: inlining (`assetsInlineLimit: 0`) | Strict CSP (`font-src 'self'`) and no third-party font requests |
| 2026-10-17 | One primary action per step; focus moves to the step heading on navigation | NN/g / Refactoring UI hierarchy; screen readers announce the new step |
| 2026-10-17 | Display font Pixelify Sans → Oxanium; removed the "Plain headings" option | User feedback: the pixel font was hard to read, especially version numbers. Compared Chakra Petch, Oxanium, Space Grotesk, Bricolage Grotesque and Sora; Oxanium kept the blocky character with the clearest digits ("1.21.11"). |
| 2026-10-17 | Category filter on mod search: one scrollable row of icon chips, multi-select narrows (AND, like modrinth.com), stable order | User request. One row keeps the sticky search panel short; chips stay put so a click never lands on a shifted chip; active filters are named in the status line and the Clear chip. |
| 2026-10-17 | Global base styles moved into `@layer base` | Unlayered rules were beating Tailwind utilities (scrollbar hiding, focus overrides) |
| 2026-10-17 | Players get a `players/mods/` folder of jars instead of a `.mrpack` | User request: copying jars into `.minecraft/mods` works with every launcher. Jars come from cdn.modrinth.com (CORS allowed, added to CSP), are SHA-1 verified, and ship with plain-text install steps. |
| 2026-10-17 | Product renamed "Composter" → "MCServerSetup" (text only; storage keys and the compost-bin logo kept for now) | Owner's choice. Descriptive and easy to find. Risk noted: Mojang's usage guidelines bar "Minecraft" as the dominant name and "MC" is a grey area; the not-affiliated notice stays in the footer and README. Revisit before a public launch. |
| 2026-10-17 | New logo: an isometric copper block that is also a rack server (three bays, green/green/amber status lights) | The compost bin no longer matched the name. Compared a plain server block, a block with a lit doorway and a front-on pixel tower at 128/48/32/16 px in both themes; this one reads as "block + server" even at favicon size. Colours are fixed brand values, not theme tokens. |
| 2026-10-17 | Side column replaced by a bottom dock plus an on-demand server panel | User feedback: the always-on column was distracting and had nested scrolls. The dock keeps mods and "Next" one glance away (like the game hotbar); the panel opens beside the content on desktop, keeps the linked YAML highlight, and scrolls only within the active tab. |
| 2026-10-17 | Server step: two-column section grid via container queries; Advanced splits switches and values into separate columns | User feedback: after the side column became on-demand, the 720px form looked thin on a wide page. Container queries keep one column when the panel is open. |
| 2026-10-17 | Palette rebuilt for both themes: explicit elevation levels, `.card` and `.btn-secondary`, white chrome in light, one copper fill with a dark label in both themes, theme-specific focus and selection colours, fixed signal colours for badges, no grain in light | User feedback: the light theme was grey-on-grey (cards, secondary buttons and badges blended in) and the copper went muddy. Every pair re-checked by script and axe in both themes. |
| 2026-10-18 | Palette redone as a designed system:<br>- OKLCH role table with deepslate neutrals (hue 255).<br>- Copper per theme: deep with a white label in light, bright with a dark label in dark.<br>- Cool slate page with white cards in light; quieter button outlines; no card shadows.<br>- Dark secondary text raised to match light.<br>- New `.btn-selected` so solid copper is reserved for actions. | User feedback: the previous fix was the wrong approach (tuned pair by pair). Researched Radix, Primer, Material 3, Carbon, Atlassian and APCA, then iterated on the live app:<br>- R1: three directions; deepslate chosen over warm stone and graphite.<br>- R2: research-range role table.<br>- R3: page and card were too close in light; dark selected rows were too heavy; four solid orange bars on the Server step.<br>Each round got a squint and greyscale pass; the final palette has 0 axe violations in both themes. |
| 2026-10-18 | Light theme removed: dark only, no theme switch. The "Display options" dialog keeps only "Reduce motion"; `public/theme-init.js` became `options-init.js`. | Owner's call: the light theme still did not look right, and one well-tuned theme is simpler to keep consistent. Old saved theme choices are dropped on load; `color-scheme: dark` keeps native controls dark whatever the OS prefers. |
| 2026-10-18 | Kits hardened against start-up loops:<br>- No `REMOVE_OLD_MODS` (the image already prunes old and unlisted Modrinth files).<br>- No `OVERRIDE_ICON`, so the icon downloads once.<br>- Icon hint names hosts that block downloads.<br>- The run guide and README warn that Docker Desktop caps memory (needs MEMORY + 2 GB; Linux: use Docker Engine).<br>- Four new troubleshooting entries: OOM kill, half-made world, icon 403, OpenCL. | A real kit crash-looped for over an hour:<br>- Docker Desktop's 7.5 GiB VM OOM-killed the 8 GB heap 104 times.<br>- C2ME's OpenCL add-on crashed the first start, leaving a world without world gen settings ("Overworld settings missing").<br>- A Fandom icon returned 403.<br>- Every restart re-downloaded every mod. |
| 2026-12-23 | Simplification, part 1:<br>- Version shows the chosen version and what a server needs; the full list is on request.<br>- Browsing mods hides libraries (JEI and Jade stay); typing a name searches every mod, client-only ones included.<br>- The performance pack offers only mods with a build for the version.<br>- Step bar shows real status, no green checks for passed steps.<br>- Mod problems are fixed from the Export notice.<br>- Kit, compose download and copy all require the EULA and no open errors. | User feedback: the site felt a bit complex. A review found 54 controls on a first step that was already answered, 13 libraries in the first 20 mods, a one-click pack that caused a warning on the default version, and three ways to take a compose file with `EULA: "FALSE"`, which never starts. |
| 2026-12-23 | Existing servers, part 2:<br>- An imported compose file is kept and edited in place; only changed settings, the mod list and what the image needs are written.<br>- The running server stays on record (`deployed`) while a risky new file waits (`pending`) for "It runs the new file"; harmless files move on by themselves. Earlier files that nobody confirmed are remembered too, and going back from one is a warning that starts with "If your server already runs…".<br>- Any risky file leads to the update steps, not to the first-start guide, also for a server made here.<br>- Taking a player off a list is not enough, because the image only adds to the server's own lists: the update steps then have the command. Synchronizing the lists would also remove players who were added in the game.<br>- Export shows how to update a running server; after an import the kit no longer opens the "start a new server" guide.<br>- "Set up a new one" gives the setup another name, because Docker replaces a server with the same project name.<br>- Share links ask before replacing a setup, say when they are damaged, and are not trusted for slugs or setting values.<br>- "Check for updates" lists mods, libraries and the Fabric loader with a checkbox each. A library stays when a mod that uses it is held back, and any row, also a picked library, is locked when a ticked update needs it. | Three reviews. The first found that importing a file and exporting it again upgraded every mod, turned flight on, and could start an empty world. The second found that rebuilding the file, even with everything known carried over, still lost bind addresses, volume subpaths, backup settings and networks, and that the world warnings vanished right when the steps were needed. Editing the original removes that whole class of loss. The third found what an edit leaves behind: backups of a world that moved, variables turned into plain text, removed mods and players that stayed. |
| 2026-12-23 | Simplification, part 3, the Server step:<br>- One "Essentials" card and two closed rows, in place of six open sections.<br>- New setups start with 10 players, automatic memory (3 GB at least) and storage that suits the host. Saved setups and links keep the values they had: `DEFAULT_SERVER` is frozen and new values live in `newSetup()`.<br>- "Where will it run?" is asked once and used by the guide and the README. On a phone nothing is preselected.<br>- Usernames that cannot exist, and a list of players with nobody on it, are warnings.<br>- The technical keys stay visible next to the labels. | The step showed some 30 controls at once, and most people need six. The owner had earlier asked for the keys and for docker-compose.yml in the dock, so both stay. |
| 2026-12-23 | Simplification, part 4, from the kit to friends:<br>- The guide goes on after "docker compose up": join it yourself, then let friends in by Wi-Fi, a tunnel or an open port, with a message to paste in the chat.<br>- Ticks are saved. A later kit asks whether it is for the running server or a new one.<br>- Mods that friends can join without but want (voice chat, JEI, REI, Jade, WTHIT, AppleSkin, JourneyMap) go in the players' folder as "Recommended". The list in `sides.ts` is by hand, because Modrinth gives them the same side data as Lithium.<br>- The update steps say when friends need new mods or another version, until that step is ticked (`friendsHave`): downloading a kit does not mean that friends have it.<br>- Backups of a server that already makes them never move with the host.<br>- Export remembers the last kit and says when it is out of date. | A review of the first draft found that the step for friends vanished with the download, right when it was needed. The guide ended where most people get stuck: reaching the server from outside. Voice chat went to the server only, so friends had nothing to talk with and nothing said why. playit's steps and Simple Voice Chat's `voice_host` were checked against playit's own pages; its free limits were not, so the guide only says that it is free to start. |
| 2026-12-23 | Simplification, part 5, dock and phones:<br>- See section 4: one inventory button, one primary button per screen, a shorter header, the inventory as a list.<br>- Mod results in two columns when there is room; "Sort" appears once there is something to narrow down. | On a 375px phone the header took 148px of the screen for good, icon-only buttons had no names, and Export's main button was below the fold. |
| 2026-12-23 | UI/UX review of the whole app, on phone, tablet and desktop:<br>- Failures say what happened and stay on screen, with one "Try again": search, version list, mod checks, kit download, a share link that cannot be copied.<br>- Warnings appear next to the setting that causes them, and a closed row that holds one says so and opens.<br>- Changing the version keeps the mods by default; removing them can be undone.<br>- After the first start the kit card and the guide go on to "join it and let friends in" instead of "update your server" (`startedPrint`).<br>- The search survives a change of step. "Sort" moved from the search card to the results line.<br>- On phones the Mods step leaves out its explanation and shortens the performance pack, so that the first mod is on the first screen. "Clear" keeps its place at the end of the category row, so that a second click on a chip never lands on it.<br>- Two skip links, focus that never falls back to the top, 44px targets on phones, forced colours, 400% zoom. | A review by task, code and measurement found 66 problems. The common ones: messages that vanished or blamed the wrong cause, warnings counted in the step bar but explained only in Export, focus lost after a click, and icons of 8px in small buttons. |
| 2026-12-23 | Second UI/UX review, with every text and message:<br>- Words: one name for each thing (glossary in section 8), in the page, the messages, the guide and the files of the kit.<br>- Mods: a "Popular" row for people who know no mod by name; a search without results says whether the mod exists for another version and which one.<br>- Warnings have the button that ends them (change back, add back, another version, remove); what only informs is a note and is not counted.<br>- Version: "Go back to" the version of the server or of the last kit.<br>- Export and guide: the page asks whether the server runs instead of guessing, folds the steps done before, and on an update offers a message for friends who already play.<br>- Phones: "Send it to my computer", because the kit cannot run there.<br>- An opened link or a new start gets a free name when a server from here has the same one, because Docker would replace it. "Set up a new server" also takes another port, and says which ports of mods both servers would still share. So does a file for another image, which only gives its settings.<br>- A change of only the players' mods shows only the step for friends.<br>- Back closes dialogs; a double click never presses the next button.<br>- Unchecked mods and mods from other sources are never counted as none. | It was gone through as a newcomer, on a phone, as a returning admin and message by message, which left 131 findings. The common ones: three to four names for the same thing, warnings without a way out, "update your server" shown to people who never started one, and messages that promised more than the page can know. Two independent checks of the result found 84 more, mostly in what the first fixes had left out: updates with nothing to update, answers that a reload forgot, double clicks, long names, and texts for imported files. |
