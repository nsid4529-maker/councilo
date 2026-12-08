# Councilo

A council tax companion for residents of **Newham and Southwark**. It helps people compare a bill with published rates, work out their next step, and prepare the letter or form they need. The resident reviews and sends everything themselves.

**Status: working prototype.** It is not a council service, has not been released to residents, and all demo and test data is synthetic.

![Councilo's free check, running locally with synthetic data](docs/free-check.png)

## What it does

- **Free check, no account needed.** Pick a situation (moving, can't pay, being chased, a bereavement, a band that looks wrong) and get a short plan with links to official guidance. Supported PDF bills are read on the device and not uploaded.
- **Case workspace.** Keeps drafts, references, contact notes, deadlines and payment records together for each council.
- **Documents.** Residents cover private content and review each page; only the flattened, redacted copy is saved.
- **Chrome form helper.** Fills recognised council form fields from details the resident has confirmed. It never signs in, solves CAPTCHAs, accepts declarations, pays or submits.
- **Optional AI suggestions.** With separate consent, OpenAI can suggest form mappings or read redacted pages. The resident reviews every suggestion.

## Try it

Needs Node.js 22.13 or newer.

```bash
npm ci
npm run demo
```

Open http://127.0.0.1:4174. The demo uses made-up data held in memory; sign-in, notifications and council connections are off.

## How it is built

| Folder | Contents |
| --- | --- |
| `dist/` | Browser app: plain JavaScript modules, no UI framework. This is source, not build output. |
| `worker/` | Server Worker: sign-in, encrypted storage, documents, reminders and AI requests |
| `extension/` | Chrome (Manifest V3) form helper |
| `scripts/` | Demo server, build and security checks |
| `tests/` | Unit and integration tests, plus Chrome journeys in `tests/browser/` |

Saved records are encrypted with AES-256-GCM using a server-side key. The server can decrypt them, so this is not end-to-end encryption. Council passwords and PINs are never collected.

## Tests

| Command | Result on 8 December 2026 |
| --- | --- |
| `npm test` | 1,939 passed |
| `npm run test:journeys` | 21 passed in headless Chrome at desktop and phone sizes (needs Google Chrome) |
| `npm run build` | Passed (needs Git and Python 3.8+) |

## Not proven yet

- Keeping residents' records separate on the live hosting setup; this is tested locally only.
- The form helper on complete, signed-in council journeys.
- Reminder delivery to real phones and desktops.
- A full accessibility audit, and a professional review of the Bengali translation.

## Running your own copy

The app address and hosting project ID here are placeholders. Set the address in `extension/policy.js` and the project in `.openai/hosting.json`, then build. `.env.example` lists the storage and reminder settings. `OPENAI_API_KEY` is only needed for the AI suggestions. Keep secrets in the hosting environment.

## About this repository

This is a clean snapshot of a private working repository. Internal planning notes and the development history are not included.

Postcode data: Office for National Statistics, licensed under the Open Government Licence v3.0. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. PDF rendering uses [PDF.js](https://mozilla.github.io/pdf.js/); its licence is in `dist/vendor/pdf.LICENSE`.
