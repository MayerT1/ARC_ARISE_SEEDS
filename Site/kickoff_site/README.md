# SEEDS kickoff site

Source: `Site/kickoff_site/` in the repository. Published by `.github/workflows/pages.yml` at
`https://mayert1.github.io/ARC_ARISE_SEEDS/kickoff/` on every push to `main`.

Everything on the page comes from `site.json`. Edit it on GitHub; the site updates about a minute after you commit.

| Section | `site.json` key |
|---|---|
| Date, time, room, hosts | `event` |
| What we leave with | `outcomes` (ids `O1`–`O4`, used as tags in the agenda) |
| Agenda | `agenda` (each session can carry `links`: `[{"label", "url"}]`) |
| Who does what | `partners` |
| Getting there (map, directions, parking) and the dietary-needs email | `logistics` |
| Before you arrive | `prework` (`text`, optional `link` and `label`; `"dietary": true` adds the email link) |
| Links | `links` |

The map uses Leaflet and OpenStreetMap; points are `logistics.points` (`lat`, `lon`, `kind`: `entrance` or `parking`).
