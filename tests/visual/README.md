# Offline mobile visual QA

These tests render the actual application with isolated, synthetic places and offline map/auth/search/photo fixtures. They do not connect to Supabase, modify real accounts, or require a Vercel login. The generated images are layout references, not live map-tile screenshots.

Install test dependencies in a separate temporary directory, not in the deployed project:

```sh
npm install playwright leaflet@1.9.4 leaflet.markercluster@1.5.3 @fortawesome/fontawesome-free@6.5.1 lz-string@1.5.0 html2canvas@1.4.1 @fontsource/inter world-atlas topojson-client
npx playwright install chromium --only-shell
```

Run from the project with NODE_PATH and QA_NODE_MODULES set to that temporary directory's node_modules. Optional PHONE_W and PHONE_H set the view size; ARTBOARD_OUT chooses the output folder. For isolated cloud Linux environments where browser downloads are unavailable, install @sparticuz/chromium in the temporary directory and set QA_SERVERLESS_CHROME=1.

```sh
node tests/visual/mobile-artboard.cjs
node tests/visual/signed-in-artboard.cjs
node tests/visual/marker-stress.cjs
```

The first two scripts capture 33 screens at 390×844 by default. They cover search, Add Location, categories, photos, saved modes, filters, travel profile, settings, account, sharing, and approvals. The third tests edits with 304 synthetic places and verifies the other records remain unchanged.

Use Pillow to assemble the screenshots into a single image and a self-contained HTML artboard:

```sh
python tests/visual/build-artboard.py path/to/qa-artboard
```

Set QA_REDUCED_MOTION=1 for the mobile reduced-motion run. Optionally install axe-core in the temporary QA dependencies and set AXE_AUDIT=1 to record WCAG 2.1 AA automated checks across representative views. The mobile test also checks keyboard focus and Escape behavior for the photo and travel dialogs. Automated checks complement, rather than replace, manual accessibility review.

Set QA_KEYBOARD=1 to simulate a shorter visual viewport while the layout viewport remains unchanged (the mobile keyboard case). The test verifies search, editor, focused notes and Save remain above that viewport edge. This tests layout logic, not an actual iOS keyboard.

The map focus checks isolate collection and filtered pins, verify the rendered marker/cluster counts, and clear scope without changing saved data.

Saved place, map-popup and Add Location photos share an accessible photo gallery; the fixture test checks thumbnail opening, navigation and focus restoration.

QA_DRAFT_SYNC=1 exercises simulated cross-device revision changes while an unsaved editor draft is minimized or Account is open, then verifies the remote update only loads after cancelling. QA_INTERRUPTION=1 checks that a rapid navigation during the phone search-to-add transition never opens a late draft, and that a minimized sheet actually becomes invisible while retaining the draft. QA_COLLAPSE=1 checks the latter independently, including with reduced motion.
The draft-sync fixture also simulates a server revision conflict and verifies the edited note, both photo links, and all existing places remain in the account's local recovery draft. It uses mock responses and intercepts all network requests. An unchanged inbox refresh must retain the same card element rather than re-render the list.

QA_RANKING=1 checks a real-world ambiguity fixture (historic Colosseum and adjacent pedestrian area) in global, Add Location and country search. It verifies the landmark comes first and the selected coordinates are accurate without saving.

QA_TRANSITIONS=1 checks the actual in-flight phone sheet geometry (no clip-path or narrow intermediate panel) and saves a transition frame separately from the settled mobile artboard.
