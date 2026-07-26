# Blank Page

One click and you are typing.

Blank Page creates a note that is **already named, already filed and already tagged**, so the
gap between "I need to write this down" and "I am writing" is a single action. No modal, no
naming decision, no template language to learn.

It was built for a real problem: sitting down in a lecture and needing to dump what the
professor is saying, right now, with the filing sorted out later.

## What it does

- Adds your capture profiles to the **folder context menu**, so a right click on `Physics`
  creates `Physics 2026-07-26.md` inside it.
- Puts the same action on the **ribbon**, on a **command** you can bind to a hotkey, and on a
  **URL** (`obsidian://blank-page?vault=MyVault&profile=Class%20notes`) so a system wide
  shortcut can open Obsidian straight into a fresh note, even with the app closed.
- Optionally **takes over the native "New note"**: an empty note created inside a folder your
  profile owns gets the template and the name automatically. Nothing new to learn.
- Optionally logs every capture to an **inbox file**, one line per note, so a later pass (by
  you, a script, or an AI agent) knows exactly what is still raw. Wikilinks follow renames, so
  the queue never rots.
- Picks the profile and the destination from a **schedule**, if you give it one:
  `mon 08:00-11:40 > Courses/Data Engineering`.

## Profiles

Everything is a profile, so the plugin bends to your workflow rather than the other way around.

| Field | What it does |
|---|---|
| Name | Shown in the folder menu and in the command palette |
| Folder | Scope of the profile: the fixed target, and the subtree where it takes over the native "New note". Empty means the whole vault |
| File name | Pattern with placeholders, for example `{{folder}} {{date}}` |
| Template | Written into the note. Keep it short: the point is a blank page, not a form |
| Schedule | Time slots that make this profile active, with an optional `> folder` override |
| Follow the folder you are in | The note lands next to the note you have open, inside the scope |
| Add to inbox | Log the capture in the inbox file |
| Open in a new tab | Off by default |

### Placeholders

`{{date}}` `{{date:YYYY-MM-DD}}` `{{time}}` `{{time:HH-mm}}` `{{folder}}` `{{folderPath}}`
`{{folderSlug}}` `{{n}}` `{{n:3}}` `{{title}}` `{{vault}}`

Date patterns use the same tokens as the rest of Obsidian.

## Two ready made profiles

**Quick note**: no folder, name `{{date}} {{time}}`, empty body. Good for a hotkey.

**Class notes** (one click in settings): name `{{folder}} {{date}}`, frontmatter with `type`,
`course`, `date` and the tags `class`, the course name and `raw`. Takes over the native
"New note" inside the course folder and logs to the inbox. During the term you right click the
course, dump whatever you hear, and the queue tells you later what still needs cleaning up.

## Install

Until it lands in the community store: copy `main.js` and `manifest.json` into
`<vault>/.obsidian/plugins/blank-page/`, reload the plugin list, enable it. Or install it
with [BRAT](https://github.com/TfTHacker/obsidian42-brat) pointing at this repository.

## Why not Templater or QuickAdd

Both are excellent and both are bigger than this. Templater is a template engine, QuickAdd is a
macro system: with either one you can build this, after you learn it. Blank Page does one thing
and needs no scripting. The overlap is deliberate and the scope is not.

## License

MIT
