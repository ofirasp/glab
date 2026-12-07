# V19 · UPS case with opposite side controls and shorter cover spacers

The blue body attaches behind the existing display; the orange cover carries the UPS. This revision changes both parts. Print the V19 body and cover together; earlier covers are not compatible with the revised closure positions.

## Changes

- The Ø13 mm switch is low on the display-right side panel, toward the display-facing base. The former upper switch opening is closed.
- The Ø8.5 mm adapter input is directly opposite on the display-left side panel, at exactly the same height and depth. Its former position is closed.
- The 14.5 × 8.5 mm rectangular 5V-output opening is centred on the lower sloped orange cover face. The former side opening is closed.
- The unmarked Ø5 mm auxiliary hole stays in its previous position on the display-left side.
- Four UPS spacers are shortened from 9.9 to 4.95 mm. Their bores remain Ø3.3 mm.
- The UPS and its four mounts move 5 mm toward the display top, retaining the 86 × 46 mm mounting pattern, to clear the low switch.
- The two lower cover-fastening posts and corresponding cover holes move 6 mm toward the display top to clear the switch neck. The upper pair stays in place.
- Display mounting centres, Ø4.8 mm display bores, recessed screw heads, M2 insert pockets and lower taper are retained.

Left and right are defined while looking at the display. In the CAD coordinates, the display is in front of Z=0, left is +X, top is +Y, and the cover is behind the display toward +Z.

## Files and printing

- `STL/01_display_case_body.stl`: blue body, display-facing flat surface on the bed, open side up.
- `STL/02_UPS_back_cover.stl`: orange cover, broad exterior flat section on the bed, UPS spacers upward. This file is already flipped into print orientation; the tapered end rises above the bed.
- `CAD/`: editable STEP solids and two-part assembly in assembled coordinates.
- `source/`: reproducible builder, parameters and manufacturer reference. Reference objects are labelled DO_NOT_PRINT.
- `validation.json`: digital clearance results.

Use millimetres and 100% scale. Maximum footprint is 108 × 94 mm. PETG, 0.20 mm layers, five walls and 25–30% infill are a starting point. Inspect support needs for the side bores and raised sloped cover section in the slicer. Keep all screw seats and insert pockets clear.

## Dimensions

| Feature | Dimension |
|---|---:|
| Maximum assembled size | 108 × 94 × 44 mm |
| Lower edge projection | 12 mm |
| Taper height | 14 mm |
| Side walls | 2.8 mm |
| Display base / flat cover thickness | 4 / 4 mm |
| Sloped cover normal thickness | 2.806 mm |
| Display mount pattern | 74 × 74 mm |
| Display bores | Ø4.8 mm |
| Display head seats | Ø9.6 × 2.4 mm deep |
| UPS mounting pattern | 86 × 46 mm |
| UPS spacer height / outside diameter | 4.95 / 6.8 mm |
| UPS bores | Ø3.3 mm |
| Cover screw clearances | Ø2.3 mm |
| UPS and cover head seats | Ø4.4 × 1.2 mm deep |
| Specified UPS and cover screw heads | Ø4 × 1 mm |
| M2 insert outside diameter / length | Ø3 / 5 mm |
| Insert pockets | Ø2.9 × 5.2 mm deep |
| Switch opening | Ø13 mm |
| Adapter opening | Ø8.5 mm |
| Auxiliary opening | Ø5 mm |
| Sloped cover output | 14.5 mm across width × 8.5 mm along slope |

The switch and adapter share Y=−33 mm and Z=12.5 mm; their centres lie on opposite X side faces. The switch opening leaves 2 mm of material above the inner base floor. The output centre is X=0, Y=−40, Z=28 mm, cut perpendicular to the sloped cover face. The four UPS centres are X=±43, Y=−18 and +28 mm. Cover closure centres are (−48,41), (48,41), (−50.4,−21), (50.4,−21) mm.

## Fasteners

Nominal lengths are shank lengths below the head. No specified screw exceeds 20 mm.

| Connection | Hardware | Details |
|---|---|---|
| UPS to cover | 4 × M2 × 12 mm, M2 nuts and thin insulating washers | Heads enter from the outside of the orange cover. The tip projects 2.65 mm beyond the PCB underside. A washer up to 0.5 mm and a roughly 1.6 mm nut leave about 0.55 mm of tip; verify against actual hardware. Do not reuse the earlier 20 mm screws in these shortened supports. |
| Cover to body | 4 × M2 × 12 mm; 4 × M2 inserts, Ø3 × 5 mm | Inserts sit 0.1 mm below the mating face. The screws engage the full 5 mm insert and have 1.8 mm tip clearance. Do not substitute longer screws. |
| Body to display | 4 × original M4 screws, at most 20 mm | Heads enter from inside the body. The seats leave 1.6 mm of plastic, so a 20 mm screw provides at most 18.4 mm beyond the body for the existing spacers and receiver. Select length against those actual fittings. |

The M2 head recesses leave the specified 1 mm-thick heads 0.2 mm below the surrounding cover surface. The Ø2.9 mm insert pockets provide 0.1 mm nominal interference for the specified Ø3 mm inserts; check the actual printed fit before installation.

## Assembly and fit

1. Fit the blue body to the original display mounting pattern.
2. Fit the low switch on the display-right side and adapter connector directly opposite. Fit the output connector in the sloped orange cover.
3. Attach the UPS to the four shortened cover spacers. Battery holders face inward toward the display. Use the shorter screws above and avoid bending the PCB.
4. Route leads clear of the cover posts and ventilation slots. Fit the four inserts in the body and allow them to cool before closing.
5. Close with M2 × 12 mm screws. Check the hinge sweep and connector/cable clearance on a dry fit.

The manufacturer reference leaves 7.95 mm between the battery-holder envelope and the inner floor. The shorter spacers leave only 4.95 mm between the modelled PCB top and inner cover. The manufacturer reference omits component bodies and cables: check real component height in that gap before printing the complete cover. The actual switch body, connector housing, nut and wiring may extend beyond the simple clearance envelopes tested below.

## Digital verification

Both printed solids are valid single, connected watertight meshes, at print Z=0. Body/cover/UPS reference intersections are zero. The previous switch, rectangle and adapter positions are filled. New side bores are coaxial. A straight Ø13 × 18 mm switch-neck envelope clears the body, cover and simplified UPS reference. A 14 mm-deep straight envelope behind the cover output clears the UPS reference. UPS and cover screw shafts clear the model, and all specified screw lengths stay within 20 mm.

This is a digitally checked revision, not a physically verified fit. Component heights, actual connector bodies, printed tolerances, display receivers and hinge motion still need a dry fit.

Rebuild from the package directory with Python, CadQuery 2.5.2, trimesh and numpy:

    python source/build_case.py
