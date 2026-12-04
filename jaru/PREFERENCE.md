# Preferences

## Standing assumptions

- Routing: Transitous (keyless, open source and non-commercial use). Digitransit is not an option
  (no key). Why: the user cannot register for a Digitransit key.
- Indoor and station data: OpenStreetMap only; no mall map data (Visioglobe, Mappedin) without a
  licence. Why: the user chose OSM-only on 2026-11-24 and believes OSM can beat paid platforms.
- Exit sign destinations: City of Helsinki station guide PDFs, used only when the parse fits the
  OSM exit letters.
- Stack: Bun, Better-T-Stack scaffold, React, MapLibre, OpenFreeMap tiles; English UI.
- Shipping: commit to `main` in the public repo pnupu/metro-optimizer, then publish
  `apps/web/dist` to Vinssi Pages site 01a20f12-9634-71b9-bf3c-95b9ab38f23d.
- Indoor floors in text: words, not OSM level numbers (street level, the platform, the building's
  own floor name, or a count of floors from the street). Why: the owner found the indoor
  instructions bad on 2026-12-04, and no station sign shows a level number.
- Walk steps: turns from the path geometry, no landmarks. Why: turns work at every station; OSM
  has shops in few of them (question round 2026-12-04, auto-mode pick, critic agreed).
- A change to the look of the 3D view: mockups from the real renderer first, then build the pick.
  Why: two rounds without mockups (T008, T009) did not satisfy the owner (question round
  2026-12-04, auto-mode pick, critic agreed).
