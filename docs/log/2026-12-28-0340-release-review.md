# Review of the release (PR #164)

Independent agent review, by reading and by attacking the finished folder.

**The server** listens on 127.0.0.1 only. 23 addresses that try to leave the folder were refused or found nothing: dots plain, encoded and encoded twice, backslashes, drives, network paths, streams, devices. Another host name gets 403, writing 405.

**The start script** asks for no admin rights. The relaxed execution policy holds for its own process only, and nothing is installed or set. Windows compiles the small server when it starts, into its folder for temporary files.

**The folder** (83 files, 48.5 MB) holds no token, no name or folder of this laptop and no source map.

**Changed in the review**
- A connection that broke off at a bad moment could end the server in the middle of a race. It now survives; 60 broken connections in a row did it no harm.
- The licence of meshoptimizer was missing. Its decoder comes with Three.js, but has an author and a notice of its own. It is in the folder and in the credits now; the review of #158 had missed it.
- `npm run release` itself now looks for folders of the builder, access tokens, private keys and source maps, and stops when it finds any.
- The README explains the release again.

**Not run again:** `npm run release:check` with Chrome after these changes. **Not tried:** another computer, Windows 10, other browsers, and virus scanners, which may be wary of a script that starts a server.