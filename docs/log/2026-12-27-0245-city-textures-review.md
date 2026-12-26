# Review of the city textures (PR #35)

Independent agent review: read the shader and loading code, merged main, ran typecheck, build, tests and one portrait shot at stage 6.

- **Licences:** `src/world/assets/LICENSES.md` records page, download URL, author, licence and date for all 11 outside sources. All are listed as CC0 from Poly Haven or ambientCG; the pages were not opened again. The two road masks are our own.
- **Fixed:** pavement, kerb and asphalt stain patterns were not periodic over the origin step and would have changed for one frame every 1024 m.
- **Docs:** `ARCHITECTURE.md` now allows bundled CC0 textures as well as generated ones.
