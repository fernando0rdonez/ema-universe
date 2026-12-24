# Ema's universe

An interactive 3D universe for young children: zoom from the planets to the stars, the Milky Way, other galaxies and the cosmic web. A recorded voice says the name of everything they touch. The interface and the voice are in Spanish.

Live site: https://ema.dintinamo.com

## Features

- Five places at different scales plus two landing sites (Apollo 11 on the Moon, Perseverance on Mars), 66 objects to visit
- Four black holes drawn with a light-bending shader
- Spoken missions: 51 riddles, 8 expeditions with badges and an endless "which is bigger?" quiz
- A size line-up with real proportions and a discovery album
- Touch (pinch, drag, tap), mouse, keyboard and TV remote

## Run it

There is no build step. Serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Opening `index.html` straight from disk does not work, because textures and audio are loaded with `fetch`.

## Files

| Path | Contents |
| --- | --- |
| `index.html` | Page, styles and interface |
| `js/data.js` | Objects, facts, riddles and photo credits |
| `js/objects.js` | Textures, shaders and builders for planets, stars, photos and black holes |
| `js/levels.js` | The five places and where everything is |
| `js/surface.js` | 3D models, ground and the two landing sites |
| `js/compare.js` | Size line-up |
| `js/audio.js`, `js/voice.js` | Voice playback, sound effects and the position of each clip in `voice/*.mp3` |
| `js/app.js` | Camera, navigation, missions, album and controls |
| `models/` | Spacecraft, rover and astronaut from NASA 3D Resources, merged and scaled |
| `lib/three.min.js` | three.js 0.160.1 |

Progress is saved in the browser's `localStorage`.

After changing a script, raise the `?v=` number in `index.html` so browsers and the CDN load the new one. Images, audio and models are cached for 30 days: give a changed file a new name.

## Accuracy

Distances between objects are shortened on purpose: at real scale the screen would be almost empty. Sizes in the line-up use real radii, although those of giant stars and black holes are estimates.

## Credits

Planet maps and sky by Solar System Scope (CC BY 4.0). Photos by NASA, ESA, CSA and ESO. Spacecraft models by NASA. Main voice generated with ElevenLabs; the mission voice was made with Kokoro-82M (Dora). Every line is recorded in advance. The full list is in `js/data.js` and on the credits screen inside the album.
