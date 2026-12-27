# Labyrinth3D — First-Person Maze Escape 🏛️

Escape a torch-lit ancient stone labyrinth in first person — hand-written raycasting, no WebGL.
**Live:** https://siddhesh3586.github.io/labyrinth-3d-maze/

## Features
- **Procedural seeded mazes** — Easy 11×11, Medium 15×15, Hard 21×21 cells; same seed = same maze, shareable `#seed=…&diff=…` links, plus a date-seeded **Daily maze**.
- **First-person raycaster** — DDA grid traversal per screen column, fisheye correction, procedural stone-brick wall texture with mortar lines and carved meander notches, distance shading, torch flicker + vignette, floor/ceiling gradients.
- **Billboard sprites with a z-buffer** — glowing exit door, golden key and collectible gems are correctly occluded by walls.
- **Objective loop** — Medium/Hard exit stays locked until you claim the golden key; gems are optional treasure that raise your star rating.
- **HUD** — objective line, timer, steps, gem count, key state, compass strip (N/E/S/W), sprint stamina bar.
- **Fog-of-war minimap** (toggle `M`) showing only explored passages; **hint** paints the true BFS path for a few seconds at +15s penalty, 3 per maze.
- **Win screen** with 1–3 stars (time + gems − hints), next level grows the maze, best times per difficulty, lifetime stats (escaped / best / gems) in localStorage.
- **Sound** — WebAudio gem chime, key jingle, locked thud and win arpeggio; mute toggle. No audio files.
- Mobile-first: virtual joystick + drag-to-look, big touch targets, reduced-motion support, aria labels.

## Controls
| Input | Action |
|---|---|
| `W` / `↑` | Walk forward |
| `S` / `↓` | Step back |
| `A` `D` / `←` `→` / `Q` `E` | Turn |
| Drag view | Look around |
| `Shift` | Sprint (stamina) |
| `M` | Minimap |
| `P` / `Esc` | Pause |
| Touch joystick | Move + turn |

## How it works
- **Maze generation:** iterative recursive backtracker over a cell grid (walls knocked between visited cells), then a few braided loops are opened so it feels like a labyrinth rather than a tree. Start is top-left, exit bottom-right; solvability is guaranteed by construction and verified by BFS in tests.
- **Raycasting:** for each 3px column a ray is marched through the grid with the DDA algorithm to the first wall cell; perpendicular distance (fisheye-corrected) sets wall height, `wallX` picks the texture slice, and side + distance drive shading. Sprites are projected, sorted far→near, and drawn in vertical stripes checked against the per-column z-buffer.
- **Collision:** circle-vs-wall-cells with axis-separated movement, so you slide along walls instead of sticking.
- **Hints & placement:** BFS from the player gives the true shortest path; BFS distances from the start place the key in the far quartile and spread gems apart.

## Honest notes
- Everything runs locally in your browser — no backend, no accounts, no tracking. Stats and best times live only in `localStorage`.
- Vanilla HTML/CSS/JS. GSAP (CDN) is only a decorative entrance layer and the game works fully without it.

Built by Siddhesh Mahadik — project #80 toward 100 live projects.
