# Web data builder

A static page that builds `ux0:data/dq1v/` from the player's own Dragon Quest APK and Dragon Quest V APK + OBB, in the browser. Nothing is uploaded; the only thing it downloads is `dq1.patch`.

1. `dq1sources.ts` unpacks the Dragon Quest APK into the buffers the patch refers to; `xz.ts` unpacks the patch (both in a worker).
2. `pipeline.ts` runs the converter of [dqv_vita](https://github.com/frangarcj/dqv_vita/tree/main/web) unchanged; its design is described there. The files that the patch changes stay in memory.
3. `dq1.ts` writes each changed file as copies from both games plus the new bytes, and checks its SHA-256.

```sh
npm install
npm run check        # type check and build: dist/app.js (committed) and test/.dist
node test/convert_node.mjs DragonQuest.apk DQ5.apk main.105.com.square_enix.android_googleplay.dq5.obb /tmp/dq1v      # exits 0 only if every file matches
```

To serve it locally, put `index.html`, `dist/app.js` and `../dq1.patch` in one folder, as `.github/workflows/pages.yml` does. The headless test peaks at about 1 GB of memory. Tested in Chrome; Firefox and Safari are untested.
