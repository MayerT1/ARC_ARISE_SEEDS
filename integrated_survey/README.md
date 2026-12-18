# SEEDS integrated survey

People draw their preferred greenbelt route on a map of their county, then answer only the questions for their role.
Facilitators watch the drafts arrive live and choose when the room sees them.

| | |
|---|---|
| Survey | `https://mayert1.github.io/ARC_ARISE_SEEDS/survey/` |
| One county | `.../survey/surveys/madison-al/?session=A1` |
| Facilitator | `.../survey/app/facilitator.html` |

## Try it on your computer (no Google account)

    node tools/dev_server.mjs

Open the two addresses it prints. The passcode is `practice`. Data is kept in memory and disappears when you stop it.
Add made-up people with `node tools/simulate.mjs http://localhost:8765/api demo madison-al 20`.

## Connect Google Drive (once, about 10 minutes)

1. Open the Google Sheet that should receive responses (`Integrated_Survey_Responses`). Choose Extensions > Apps Script.
2. Replace `Code.gs` with `backend/Code.gs`. In Project Settings, show the manifest, then paste in `backend/appsscript.json`.
3. Run `setup` and approve access. It adds four tabs to the Sheet and a `maps` folder beside it. The log shows the passcode.
4. Deploy > New deployment > Web app. Execute as: **Me**. Who has access: **Anyone**.
5. Put the address ending in `/exec` into `config/surveys.json` as `backend_url`. Commit and push.

After changing `Code.gs`, use Deploy > Manage deployments > Edit > New version, so the address stays the same.

| Tab | One row per |
|---|---|
| `participants` | Person who joined: letter, session, survey, role track, progress |
| `maps` | Submitted map version: miles, layers on, reasons, link to the GeoJSON file, and the GeoJSON itself |
| `responses` | Finished survey, with one column per question |
| `followup` | Email given for question 5.3, kept apart from the answers |

## Change which surveys exist

Edit `surveys` in `config/surveys.json`, then run `pip install h3 shapely` and `python tools/build.py`.
`counties` takes one or more FIPS codes, so a mixed survey is one line:

    {"id": "t3-valley", "label": "Sequatchie, Bledsoe and Van Buren", "counties": ["47153", "47007", "47175"]}

Surveys removed from the list have their folder removed. `sessions` lists the meetings.

## Change the content

| File | Holds |
|---|---|
| `content/survey.json` | Consent text, questions, plain-language help, role routing |
| `content/faq.json` | Entries the question box can find. Add other wordings under `also` |
| `config/layers.json` | Map layers and their sources |
| `surveys/<id>/zoning.geojson` | Optional zoning. Polygons with a `zone` property, WGS84 |

## How it behaves

- **Saving.** Progress is kept on the device and sent every 8 seconds. Drafts in progress sit in Google's script cache, which
  is temporary. Submitted maps and answers are written to Drive. If the network drops, people keep working and submit again later.
- **Decision criteria.** Each map stores the layers that were on and for how long, opacity, hexagon view, weights, the reasons ticked,
  and the average of all 16 planner criteria along the route next to the county average. Download them from the facilitator screen.
- **Question box.** It runs the GeoAI-Veritas MiniLM model in the browser and returns entries from `faq.json`. It does not write answers.
  The first load is about 46 MB per device, then it is cached. Until it loads, word matching is used.
- **Consensus.** The map is cut into squares about 500 m wide. Each person counts once per square their route touches or runs beside.
- **Room screen.** Open it from the facilitator screen in the same browser, then drag it to the projector.

## Before real use

- `status` is `pilot`: a banner shows and every row is marked `pilot`. Change it to `live` after the IRB determination.
- Replace the draft consent text in `content/survey.json`, and review the help text and FAQ.
