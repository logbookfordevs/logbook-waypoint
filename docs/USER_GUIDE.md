# Use Logbook Waypoint

Waypoint turns feedback on a running interface into a Queue that a developer or coding agent can act on. You can use it for one quick page without any server, or connect a coding agent to the local server when work spans routes, sessions, or agent workflows.

## Choose the shortest workflow

| Your situation | Recommended path |
| --- | --- |
| Personal notes on an interface | Switch to Journal; follow the [Journal guide](JOURNAL_MODE.md). |
| A few changes on one page | Annotate, **Copy**, and paste into your coding chat. |
| Feedback that needs to travel as a file | Select Queue items and export Markdown or JSON. |
| Work across routes or repeated agent sessions | Run the local server and connect your agent through the `waypoint` CLI. |
| A guided visual redesign | Enable Design Actions after installing Impeccable for the agent. |

Copy and export work without the server. The server becomes useful when the agent should discover, claim, update, and resolve Queue work directly.

## Install Waypoint and build the extension

Recommended for agent workflows: install the latest checksummed CLI release and the Waypoint skill:

```bash
curl -fsSL https://waypoint.logbookfordevs.com/install.sh | bash
waypoint start
```

Alternatively, install the CLI through npm and then add the skill separately:

```bash
npm install --global @logbookfordevs/waypoint
npx skills@latest add logbookfordevs/logbook-waypoint --skill waypoint --global
waypoint start
```

Use `waypoint update` to keep an installed CLI current, then `waypoint restart` to run the new server version. npm updates also refresh the skill; the curl installer also refreshes the skill unless you opted out.

Install the published extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/logbook-waypoint/fgondknhkpekdhbbkgodokmpnpadfedo). To work on the extension or use an unpacked development build, build it from the repository root:

```bash
pnpm install
pnpm build
```

Load the extension:

1. Open `chrome://extensions` in a Chromium browser.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select `packages/extension/.output/chrome-mv3/`.

Local development origins such as `localhost`, `127.0.0.1`, `.local`, and `.test` are available to the extension by default. HTML files opened from disk (`file://`) also work once you turn on **Allow access to file URLs** for Waypoint in `chrome://extensions`; the Waypoint popup links there when it is off. Agents read those Annotations with the file's URL, such as `waypoint read file:///path/to/site/*`. On another HTTP or HTTPS site, open Waypoint settings and use **Site access → Enable**. Refresh the page after granting access. When persistent access already exists, the setting reads **Enabled** instead of asking again.

## Create an Annotation

1. Open the page you want to review.
2. Select **Annotate** in the Waypoint toolbar, or use its displayed keyboard shortcut.
3. Hover the element that should change, then click or press Enter to select it.
4. Describe the desired outcome in the Annotation editor.
5. Optionally adjust the element's text, spacing, size, typography, color, layout, or other available presentation controls.
6. Save the Annotation with its save control or Cmd/Ctrl+Enter. Plain Enter in the text editor inserts a new line.

Waypoint places a numbered pin beside the Target and adds the request to the Queue. The saved record can include your comment, selector, captured text and styles, element edits, Source Identity hints, and optional visual evidence.

A comment is not required when the Annotation already contains a meaningful element edit or image attachment. A text-only edit receives the label **Text content edit** so its pin and Queue row remain understandable.

### Leave a note on text

For feedback about the words rather than the interface, such as a question on a lesson, select the passage while the Waypoint toolbar is showing and choose **Annotate** beside the selection. Write your note and save it with **Save** or Cmd/Ctrl+Enter.

The passage stays highlighted with a numbered pin, and selecting the pin reopens the note to edit or delete it. A note needs no agent bookkeeping: when you send it to T3 Code, Waypoint marks it done itself. Turn on **Track as task** when the passage needs a real change, such as rewording it; the note then stays Pending until an agent resolves it.

### Annotate several related Targets together

When the same feedback applies to several places on one page, create one shared
Annotation instead of repeating the message:

1. While annotation mode is active, hold **Shift** and select the first Target.
2. Release **Shift**, then select or deselect other Targets on the page.
3. After selecting between two and eight Targets, choose **Annotate** in the
   selection tray.
4. Write the shared brief and save the Annotation.

Temporary pins show the Target order before saving. The finished Annotation
keeps that order, appears once in the Queue, and uses one shared comment, Design
Intent, attachment collection, claim, and lifecycle. Opening it later outlines
the available Targets and lets you preview them without changing the shared
message.

All Targets must belong to the same exact page URL. Multi-Target Annotations are
feedback-only in this version, so element text, style, and CSS edits remain
available only when annotating one Target. Use **Edit selection** before saving
if you need to change the Target Set without losing the current draft.

### Screenshots and attachments

Automatic screenshots capture visual context for the selected Target when **Screenshots** is enabled in settings. Uploaded image attachments remain separate reference evidence.

Agents first receive flags indicating that media exists. Image bytes are retrieved separately only when the task actually needs them.

### Copy a screenshot

Choose the camera button in the toolbar, or press **⌥S** (**Alt+S**), to copy the visible page to your clipboard as a PNG. Annotation pins stay in the picture; the toolbar and panels do not.

### Record a clip

Use a clip for motion a screenshot cannot show, such as a flicker, a layout jump, or an animation.

1. Choose **Record a clip** in the toolbar, or press **⌥R** (**Alt+R**), and allow Chrome to share this tab.
2. After the countdown, reproduce the behavior. Waypoint hides itself so only your page is recorded.
3. Press **⌥R** again, or stop sharing from Chrome's bar. Recording also stops after 60 seconds.
4. Preview the clip, then choose **Download**.

Clips have no sound, stay on your device, and are not attached to Annotations; drop the file into your agent's chat yourself. Reloading or leaving the page discards a clip you have not downloaded. A clip can end early if nothing was moving on the page when you stopped. Recording needs `localhost` or an HTTPS page.

## Work with the Queue

Open **Queue** from the toolbar to review the current route.

- **Active** contains Pending and Claimed work.
- **History** contains retained Resolved and Discarded work.
- **Other routes** lets you move through work captured elsewhere on the same site.
- Indicators show relevant evidence such as element edits, Design Actions, screenshots, or attachments.

Select one or more active Annotations to:

- **Copy** only that selection;
- **Export** it as Markdown or JSON;
- **Discard** it while retaining history.

Use **Open** when you want to return to the captured Target and edit the existing request. Permanent deletion is intentionally separate from discard and requires confirmation. History cleanup also previews how many records will be removed before deletion.

### Understand synchronization status

The Queue reports whether local changes are:

- **Up to date**;
- waiting to synchronize; or
- blocked because the local server is unavailable.

Work created while the server is unavailable remains local. **Sync now** stays available so you can restart the server and retry without reopening the Queue. During an outage, Waypoint counts only changes it can prove are locally unsynchronized.

## Send work without the server

For a short single-page pass, select **Copy all** in the toolbar or copy a Queue selection, then paste the result into your coding chat.

Use **Export annotations** in settings when you need a route- or project-scoped JSON or Markdown file. JSON is useful for importing the records into another Waypoint environment. Markdown is convenient for a person or agent to read directly.

If **Clear on copy** is enabled, using toolbar **Copy all** removes that route's Annotations after a successful copy. Leave it disabled when the Queue should remain as a checklist.

## Connect a coding agent through the CLI

Agents use the `waypoint` CLI, guided by the `waypoint` skill. Install both with the [installer](../README.md#cli-installation), then start the server with `waypoint start`. Waypoint does not watch for new work, so annotate first and then ask your agent to read it.

A simple request such as “Read my Waypoint annotations and implement them” lets the agent survey Pending work. The normal agent path is:

```text
Survey → optional Inspect → Claim → implement → Resolve or Release
```

Survey returns compact context intended to be sufficient for normal implementation. Inspect is the optional equivalent of opening DevTools when layout, cascade, placement, source identity, or relationships between Targets remain ambiguous.

If you work in T3 Code, run `waypoint t3 login --url <MCP URL>` once, turn on **Settings → Send to T3 Code**, and use the toolbar's **Send to T3** button to send a thread every pending annotation in the project, with your comments, element details and screenshots; see [Send to a T3 Code thread](CLI_GUIDE.md#send-to-a-t3-code-thread).

If your agent has no skill support or no shell, use **Copy** and paste into the chat instead. See the [Agent CLI guide](CLI_GUIDE.md) for concrete commands, lifecycle behavior, and the command reference.

## Use Design Actions when you want guided design work

Design Actions add an Impeccable design discipline—such as Polish, Layout, Typeset, or Animate—to the normal Annotation brief.

Impeccable must be installed for the coding agent. Waypoint does not install it or guess whether the agent can load it. If you do not use Impeccable, disable **Show Design Actions** in settings to remove those controls from new Annotation authoring. Existing saved Design Intent remains visible when its Annotation is reopened.

See [Use Design Actions](DESIGN_ACTIONS.md) for setup requirements, the action catalog, Variants, Work Notices, and retained outcomes.

## Settings that change everyday behavior

- **Appearance** cycles between System, Day Chart, and Night Watch.
- **Pin color** changes the Annotation marker color.
- **Clear on copy** removes copied Agent route work after a successful text copy. It does not clear Journal notes after copying a screenshot.
- **Screenshots** controls automatic Target capture for new Annotations.
- **Show Design Actions** controls whether Impeccable-powered authoring appears for new work.
- **Keyboard shortcut** records a custom Annotate shortcut.
- **Site access** grants persistent annotation access on the current non-local site.
- **Data & Storage** separates Agent and Journal tabs. Agent controls review old Pending work, delete history, remove project records, or clear Agent data. Journal controls delete individual journals or clear all journals and notes on this device with confirmation. Clearing Journal data preserves Agent data.
- **Import/Export** moves portable Annotation records in or out of Waypoint.

## Know what remains local

The server listens only on IPv4 loopback. Annotation data is stored locally, and captured page content is treated as untrusted evidence. The GitHub installer includes the Waypoint workflow skill by default, using AFK when available and otherwise the Skills CLI. Pass --skip-skill to opt out; this preference is remembered for updates. Pass --yes to re-enable it. A skill-install failure leaves the CLI installed and prints a retry command. It does not install Impeccable or transmit Annotation content. Waypoint does not expose a public page automation API, publish changes, or send annotation content to a hosted Waypoint service.

For the complete boundary, see [Security](../SECURITY.md). For exact behavior, continue into the [documentation map](README.md) and its contracts.
