# Dragon Quest (PS Vita)

<p align="center"><img src="docs/pic0.png" width="480"></p>

*Dragon Quest* (the 1986 game, from its Android version) running inside the [native PS Vita port of *Dragon Quest V*](https://github.com/frangarcj/dqv_vita):
the maps, story, texts, monsters, numbers and music of the first game, with the engine, battles, menus and 3D scenery of the fifth. In English.

**You need your own Android copy of both games.** Neither is included; a web page puts them together on your computer.

Status: **beta** ([Releases](../../releases)). The whole story was played to the end in the Vita3K emulator, with testing aids (level 30, no damage taken, jumps between places).
**On a real Vita only the start and the speed of Tantegel Castle have been checked (beta3), and nobody has reported playing it normally from start to finish.** Reports are welcome in [Issues](../../issues).

This is an unofficial fan project, not made or endorsed by Square Enix.

## Installing

### 1. The console
* A PS Vita with [taiHEN](https://github.com/yifanlu/taiHEN) and **kubridge**: copy `kubridge.skprx` ([releases](https://github.com/bythos14/kubridge/releases/)) to `ux0:tai/`,
  add these lines to `ux0:tai/config.txt` and restart:
  ```
  *KERNEL
  ux0:tai/kubridge.skprx
  ```
* [FdFix](https://github.com/TheOfficialFloW/FdFix/releases/), unless you already use rePatch, so that the game survives putting the console to sleep.

### 2. Your two games
Exactly these three files, from your own purchases:

| file | version | md5 |
|---|---|---|
| Dragon Quest APK (`com.square_enix.android_googleplay.dq1_gp`) | 1.0.9 | `5eb8760032d39c4f00fc652e095d4db2` |
| Dragon Quest V APK (`com.square_enix.android_googleplay.dq5`) | 1.0.3 | `c2d52842b467815c2f1f36ece53e151f` |
| `main.105.com.square_enix.android_googleplay.dq5.obb` | 105 | `dd15c635f179d7cbf1deca1263313c16` |

The OBB is in `Android/obb/com.square_enix.android_googleplay.dq5/` on your phone; an APK can be extracted with any APK extractor app or `adb pull`.

### 3. The data
Open **<https://frangarcj.github.io/dq1_vita/>** on a computer, choose the three files and press Convert. It takes about a minute, and at the end it checks that every file
is exactly right. Everything happens in your browser: your files are not uploaded.

Copy the result to `ux0:data/dq1v/` on the Vita (VitaShell, by USB or FTP), so that `ux0:data/dq1v/main.obb` exists. About 530 MB.

### 4. The program
Install `DragonQuest.vpk` from [Releases](../../releases) with VitaShell. It has its own bubble, data folder and saves: it can live next to the Dragon Quest V port without touching it.

## Settings and saves
* `ux0:data/dq1v/config.txt`, one `key=value` per line: `confirm=circle` swaps Cross and Circle.
* Saves are in `ux0:data/dq1v/saves1/`. Back that folder up before updating.

## Known problems
* On the name screen, choosing the back icon with the buttons leaves the cursor without focus: touch the screen to go on.

## What is in this repository
* `web/`: the web page. It is the converter of the Dragon Quest V port plus the step that applies `dq1.patch`.
* `dq1.patch`: the differences with both games. What exists in your copies is stored as positions in them; what is new travels in the file (mainly the geometry of the 3D scenes).
* `port/`: the changes to the Dragon Quest V port ([dqv_vita](https://github.com/frangarcj/dqv_vita), commit `a4cf7a7`) that `DragonQuest.vpk` is built from.
