# Asset ownership

Generated particle artwork is grouped by renderer family, then material. All bundled particle atlases use width 1024; height follows the source frame resolution and packing requirements.

| Particle directory | Runtime dimensions | Frame views |
|---|---:|---:|
| `particles/acid` | 1024×768 | 16 |
| `particles/electrical-sheet` | 1024×768 | 16 |
| `particles/electricity` | 1024×512 | 16 |
| `particles/gas` | 1024×768 | 16 |
| `particles/ice` | 1024×768 | 16 |
| `particles/laser` | 1024×1536 | 24 |
| `particles/lightning` | 1024×768 | 16 |
| `particles/radiant` | 1024×512 | 16 |
| `particles/rock-spikes` | 1024×2816 | 32 |
| `particles/skeletal-hands` | 1024×2816 | 32 |
| `particles/spectral` | 1024×2048 | 32 |

The eight existing energy materials preserve every selected frame pixel and logical anchor from 0.8.20; their PNG layouts and JSON rectangles change together. Ground materials contain new artwork with 32 frames each. Atlas keys are cache identifiers, not filesystem paths. Named banks and playback settings are documented in [PARTICLE_ATLASES.md](../docs/PARTICLE_ATLASES.md).

The offline [packing tool](../tools/README.md) copies source rectangles at full resolution. It is not loaded by Foundry. Ground authoring PNG/JSON pairs live in the patch verification bundle, outside the runtime module.

Current shader materials are procedural and need no external textures. A future textured shader can own assets under `shaders/<material>` without introducing a ParticleGenerator or combining the two renderer choices.

The optional root `electrical.png` and user-selectable `laserbeam.wav` retain their paths and bytes. No redirect copies or unused source artwork are added to runtime folders.

Spectral adds three eight-frame soul identities and one eight-frame veil bank. Its new generated export is normalized from 887×1774 to 1024×2048 using premultiplied-alpha resampling; existing atlas pixels and metadata remain untouched. [PARTICLE_SPECTRAL.md](../docs/PARTICLE_SPECTRAL.md) documents runtime motion and controls.
