# Releasing Spurly to the Chrome Web Store

## Build

```bash
npm run build:release
```

Produces `spurly-<version>.zip` in the repo root and a `release/` folder with
the unpacked contents.

This is **not** the same as `npm run build`. The release build:

- reads `.env.production`, so `https://api.getspurly.com/api` is inlined
  instead of the localhost URL from your local `.env`;
- strips `localhost` and `127.0.0.1` from the bridge content script's matches;
- excludes `.DS_Store` and other OS junk;
- writes to `release/`, leaving `dist/` — the unpacked build you have loaded in
  Chrome — untouched;
- refuses to package if any of the above checks fail.

Bump `version` in **both** `manifest.json` and `package.json` before building.
The Web Store rejects an upload whose version isn't higher than the published one.

---

## Pre-submission checklist

- [ ] `version` bumped in `manifest.json` and `package.json`
- [ ] `npm run build:release` passes all checks
- [ ] Backend deployed — the new build calls `/imported-leads/*`, which
      404s on an older API
- [ ] Load `release/` unpacked and smoke-test against production once
- [ ] Remove any older Spurly loaded unpacked, so you're testing the real build

### Smoke test

1. Sign in from the side panel
2. Capture a profile from a LinkedIn search page
3. Import a CSV in the web app's Enrich tab, queue 1–2 leads, confirm the
   extension picks them up and rows flip to Enriched
4. Move one to People
5. Send one connection request

---

## Permission justifications

Each has to be justified in the dev console. Vague answers cause rejections.

| Permission | Justification |
|---|---|
| `activeTab` | Read the LinkedIn page the user is on to capture the profiles they select. |
| `storage` | Persist the signed-in session, the user's staged selection, and in-progress run state so work survives the panel closing. |
| `tabs` | Outreach runs open one background tab and step it through each profile. Needed to detect load completion and to close the tab afterwards. |
| `alarms` | An MV3 service worker is evicted while idle. A periodic alarm resumes queued outreach and enrichment that would otherwise stall. |
| `https://www.linkedin.com/*` | The product operates on LinkedIn: reading profile data the user captures and performing actions they initiate. |
| `https://api.getspurly.com/*` | Spurly's own backend — where the user's leads, credits and campaigns live. |
| Remote code | None. All scripts are bundled in the package; nothing is fetched and executed at runtime. |

## Data-usage disclosures

Answer honestly — mismatches with observed behaviour are a common takedown cause.

- **Personally identifiable information** — yes. Names, job titles, employers,
  locations and, where the user enriches a profile, email addresses and phone
  numbers.
- **Authentication information** — yes. A Spurly session token.
- **Not collected**: health, financial, location, web history, or keystrokes.
- Certify: not sold to third parties; not used for unrelated purposes; not used
  for creditworthiness or lending.
- Privacy policy URL is required. Pages exist at `spurly.website` and
  `spurly.web` — publish one at a stable public URL and link it.

---

## Release notes for this version (1.2.0)

> **Enrich tab.** Import a CSV of LinkedIn profiles and they now land in a
> staging area rather than going straight to your People list. Enrich them —
> Spurly visits each profile and pulls in headline, experience, email and phone
> — review the results, then move the ones you want across. Importing is free;
> you're only charged when you enrich or move a lead.
>
> **Enrichment survives a closed tab.** Runs are handled by the extension in the
> background and saved as they go, so closing the page no longer loses results.
>
> **Select all now means all.** Previously it quietly skipped anyone you'd
> already contacted. Re-messaging a connection is a normal follow-up, so it's
> allowed; requests that LinkedIn would reject (already connected, invite still
> pending) are skipped with an explanation.
>
> **Accepted invites update the connection degree.** Someone who accepted used
> to stay recorded at 2nd or 3rd degree, which could block messaging them.

---

## Known risks worth going in with your eyes open

**This is LinkedIn automation.** Chrome doesn't prohibit it, but the category
draws scrutiny and extensions in it are sometimes removed — usually for a
listing that undersells what the extension does. Describe the automation
plainly rather than softening it; an accurate listing is the best protection.

Separately, automated connecting and messaging is against LinkedIn's User
Agreement regardless of what Chrome permits. That risk sits with your users'
accounts, not the store listing, but it's worth being straight about it in
your own docs.

**Review time.** Extensions with broad host permissions on a major site get
manual review. Budget days, not hours, and don't tie a launch to it.

**The 780 KB logo.** `public/images/Spurly.png` is most of the package size for
a small on-page bar logo. Not a blocker, worth shrinking sometime.
