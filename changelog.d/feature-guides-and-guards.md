### Internal

- **The Linux e2e run stops when it would test the wrong engine.** On an arm64 Docker machine `npm ci` installs stock Electron, whose version number is the same, and the run printed "ENGINE: own". It now checks the platform first and the installed build by its recorded SHA-256.
- **The monthly Whisper check reports a cancelled job too.** When GitHub retired the `macos-14` image, the job ended as cancelled and no issue was opened. The issue now also says how to tell this from a broken credential.
- **The guides hold the lessons of the last test repairs:** the approval wait of the Whisper workflows, the oldest macOS the speech program is built for, hanging checkouts, retired runner images, and Linux e2e on an Apple Silicon Mac.
