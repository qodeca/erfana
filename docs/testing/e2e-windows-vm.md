# Windows e2e in a Hyper-V VM

**Status:** in use since 2026-12-19, and the default for `npm run test:e2e` on Windows (`WINDOWS_VM_READY` in `scripts/e2e.mjs`); `--show` runs the suite natively on the host desktop instead (owner decision). A Windows host without the [one-time setup](#one-time-setup) gets an error, not a desktop run: see [No VM yet](#no-vm-yet).

First full `electron` run, 2026-12-19 (a dated record; numbers change with the suite): 891 passed, 158 skipped, 2 failed in 1.0 h. Both failures are VM-only rows in the [flake ledger](flake-ledger.md). The skips are the specs' own Windows skips, mostly the POSIX stub-agent specs.

## Why

A local `npm run test:e2e` on a Windows host needs the host desktop to itself:

- The focus tests need Erfana to be the OS foreground window. A host in use takes the foreground away, and a locked host gives it to no window.
- Windows clamps the 1400×900 test window to a 1280-px screen. On a 1280-px host screen three pick tests failed every run, and passed 9 of 9 with the window forced to 1400×900 (measured 2026-12-18).

The VM has its own 1920×1080 console, logs on automatically and has no lock screen. Linux runs the suite in Docker (`npm run test:e2e:linux`) and macOS in a Tart VM (`npm run test:e2e:macos-vm`, [e2e-testing.md § macOS in a virtual machine](e2e-testing.md#macos-in-a-virtual-machine-tart)); this is the Windows equivalent.

```powershell
npm run test:e2e:windows-vm                               # electron, timing and perf, as test:e2e
npm run test:e2e:windows-vm -- e2e/foo.e2e.ts:42          # any Playwright arguments pass through
npm run test:e2e:windows-vm -- --show --project=electron  # natively on this desktop, no VM
```

## No VM yet

`npm run test:e2e` on Windows always goes to the VM. On a host without the setup below it stops with one of these, and runs nothing:

| Message | Meaning | Next step |
|---|---|---|
| `The Hyper-V PowerShell module is missing…` | Hyper-V is off | The owner runs step 1 (admin) |
| `This user cannot manage Hyper-V VMs…` | The user is not in Hyper-V Administrators, or has not signed in again since | Step 1, then sign out and in |
| `No guest credential at …` or `No VM 'erfana-e2e'…` | The VM was never built | Step 3 (about 30–60 min) |

Until then, `npm run test:e2e -- --show` runs the suite on the desktop. Run it from Git Bash, or set the [Git Bash environment](e2e-testing.md#prerequisites) first: that command does not set it (only `npm run test:e2e:windows-vm -- --show` does).

## One-time setup

| Step | Who | Admin? | What |
|---|---|---|---|
| 1 | Owner | **Yes** | `powershell -ExecutionPolicy Bypass -File scripts\windows-vm\owner-admin-setup.ps1 -User <windows-user>` in a "Run as administrator" window. It turns Hyper-V on only when the `vmms` service is not running (then restart), and adds the user to the local **Hyper-V Administrators** group. Then the user signs out and in. Nothing else on the host changes. |
| 2 | Owner | No | Download the **Windows 11 Enterprise evaluation** ISO (x64, English – the answer file sets en-US) from the [Microsoft Evaluation Center](https://www.microsoft.com/en-us/evalcenter/download-windows-11-enterprise). The page's link "Download Windows 11 Enterprise ISO 64-bit (en-US)" is a `go.microsoft.com/fwlink` link that downloads without the form: on 19 Dec 2026 it was `LinkId=2382600`, a 7.7 GB 26H2 image from `software-static.download.prss.microsoft.com`. The link id changes with each new image, so take it from the page; no script downloads it. |
| 3 | User | No | `powershell -ExecutionPolicy Bypass -File scripts\windows-vm\new-e2e-vm.ps1 -IsoPath <path to the ISO>`. Unattended, about 30–60 min. |

When Hyper-V already runs, step 1 only adds the user to the group; until then `Get-VM` answers "You do not have the required permission". The script finds the group by its SID (`S-1-5-32-578`), so it also works on a Windows with a translated group name (Polish: "Administratorzy funkcji Hyper-V"). A process started before the sign-out still has no Hyper-V rights: `whoami /groups` lists `S-1-5-32-578` only after the user signs in again.

What step 3 does (`scripts/windows-vm/new-e2e-vm.ps1`):

1. Creates a Generation 2 VM `erfana-e2e` under `.local\windows-vm\vm\` of the **main checkout** (git-ignored; the folder that holds the shared `.git`, so every worktree reaches the same VM and removing a worktree does not orphan it; `-VmRoot` picks another folder), sized to the host unless `-Cpu` / `-MemoryGB` say otherwise: every logical CPU but 4 (at most 32) and the host memory but 16 GB (at most 40 GB, static; 32 vCPU and 40 GB on the 36-thread, 64 GB verification host), a dynamic 160 GB disk, Secure Boot, a vTPM (with a warning and a Setup bypass if the vTPM cannot be added), the `Default Switch` (NAT) network, and no automatic checkpoints. `Set-VMVideo` fixes the console at 1920×1080.
2. Writes an answer file (`autounattend.xml`) onto a small second ISO with the Windows IMAPI2 COM API, so no ADK is needed. It wipes disk 0, installs image 1, accepts the licence and makes a local administrator `erfana` with a random 24-character password that logs on automatically. It presses Enter through the VM's synthetic keyboard (WMI `Msvm_Keyboard`) to pass "Press any key to boot from CD". After Setup it removes both DVDs and deletes the answer ISO, because that ISO holds the password in plain text.
3. Stores the guest credential DPAPI-encrypted for this Windows user in the main checkout's `.local\windows-vm\guest-credential.xml` (git-ignored).
4. Through PowerShell Direct it turns on Developer Mode in the guest (`AppModelUnlock\AllowDevelopmentWithoutDevLicense`, the [Windows build](../build/windows.md) prerequisite; without it the non-elevated run user cannot create the symlinks that the frames, open-in-browser and profile-safety specs seed, and they fail with `EPERM`), makes the auto-logon permanent, turns off the lock screen, the screen saver, display sleep and sleep, stops update restarts while the user is signed in, and registers two scheduled tasks that run in the desktop session (below).
5. Restarts the guest, then runs the provisioning task: Git for Windows, Python 3.12 and the Visual Studio 2022 C++ build tools through `winget` (node-pty is rebuilt for Electron on install; Python 3.13 can fail that build, [CLAUDE.md](../../CLAUDE.md)). Then it stops the VM.

`-GuestDefenderExclusion` excludes `C:\erfana` from Defender **inside the VM only**. It is off by default. Nothing in these scripts changes Defender, the firewall or any other setting on the host.

## How a run works

`scripts/e2e-windows-vm.ps1`, in the same order as `scripts/e2e-macos-vm.sh`:

1. **`--show`** is taken out of the arguments. With it, the script runs `npm run build:e2e` and `npx playwright test <args>` on the host and stops there. When `SHELL` is unset and Git Bash is installed, it first sets `SHELL` to Git Bash and puts `Git\bin` on `PATH` for its own process ([why](e2e-testing.md#prerequisites)). `npm run test:e2e -- --show` goes through `scripts/e2e.mjs` instead and sets neither.
2. **Default projects:** without a `--project` argument it adds `--project=electron --project=timing --project=perf`, as `npm run test:e2e` does.
3. **VM up:** it starts the VM when it is off (and stops it at the end only if it started it), then waits for an unlocked desktop. "Unlocked" means `explorer.exe` runs for the guest user and `LogonUI.exe` (the sign-in or lock screen) does not.
4. **Repository in:** `git ls-files --cached --others --exclude-standard` lists every file git tracks or would add, and Windows' own `tar.exe` packs them. Ignored files (`signing-secrets.local`, `.env`) never reach the VM. One `Copy-Item -ToSession` copies the tar over PowerShell Direct, which needs no network and no shared folder. In the guest, the old copy in `C:\erfana` is cleared except `node_modules`, `out` and `.lock-hash`, then the tar is unpacked.
5. **Arguments:** the Playwright arguments, the [passed-through variables](e2e-testing.md#headless-by-default---show-to-watch) (the `$envNames` list in `scripts/e2e-windows-vm.ps1`) and the `.nvmrc` Node major go into `C:\erfana-run\run.json`. JSON carries them, so no shell quoting layer can split or merge an argument. `OPENAI_API_KEY` is not passed and `.env` never reaches the VM, so the paid `transcription` project runs only with `--show`.
6. **Run in the desktop session:** the host starts the scheduled task `ErfanaE2E-Run`. PowerShell Direct and SSH sessions have no desktop: an Electron window started from them can never be the foreground window. A task registered with `LogonType Interactive` runs in the auto-logged-on user's desktop session, with that user's normal, non-elevated token, as Erfana runs on a user's PC. The task runs `scripts/windows-vm/guest-run.ps1`, which:
   - installs the nodejs.org Node build of the `.nvmrc` major into `C:\erfana-node`, checked against `SHASUMS256.txt` (as the macOS VM run does),
   - puts Git for Windows' `Git\bin` on `PATH` and sets `SHELL` to Git Bash – the [Git Bash environment](e2e-testing.md#prerequisites) the suite expects,
   - runs `npm ci` only when the install hash changed: the `package-lock.json` hash plus the engine choice (`ERFANA_ENGINE`), and for `own` the `electron-engine.lock.json` hash,
   - with `ERFANA_ENGINE=own`, checks that `node_modules\electron\dist\electron.exe` reports the version `electron-engine.lock.json` pins for `win32-x64`, logs an `ENGINE:` line and stops with exit code 4 on a mismatch ([own engine in the VM](e2e-testing.md#windows-in-a-virtual-machine-hyper-v)),
   - runs `npm run build:e2e`, then `npx playwright test --output=test-results <args>` with `ERFANA_E2E_WINDOWS_VM=1` (a marker only: no spec or config reads it yet, unlike `ERFANA_E2E_MACOS_VM`), and
   - writes every output line to `C:\erfana-run\Run.log` (appending with a share mode that lets the host read, and retrying a write that meets a read) and, last, the exit code to `Run.done.json`.
7. **Live log:** the host reads new lines of `Run.log` every 5 s and prints them, until `Run.done.json` appears (limit 8 h). A read that meets the guest's write is skipped and repeated on the next poll.
8. **Reports back:** the guest tars `test-results` and `playwright-report`, and `Copy-Item -FromSession` brings them into `.local\e2e-windows-vm\` (git-ignored, emptied at the start of the copy). The script exits with Playwright's exit code.

Both guest scripts stop at once unless the computer name is `ERFANA-E2E`, so they can never install or run anything on a host by mistake. `ERFANA_E2E_WIN_VM` names another VM (default `erfana-e2e`).

**Looking at the VM:** Hyper-V Manager › Connect opens the console. Use **basic** mode and do not sign in through an enhanced session: an enhanced session is RDP, which takes over the console session and leaves it **locked** when it disconnects. The focus tests then fail until the session goes back to the console (in the guest, as administrator: `tscon <session id> /dest:console`).

## Risks

| Risk | Effect | What to do |
|---|---|---|
| **No GPU in the VM** | Chromium draws in software (WARP or SwiftShader). Pages, canvases and the Monaco editor are slower than on the host. Tests with time budgets (the `timing` and `perf` projects) can fail. | First run: compare the run time and the `timing` numbers with a host run. `timing` already only records its numbers on Windows. If `perf` fails on budget, run `perf` with `--show` on the host, or try GPU partitioning (`Add-VMGpuPartitionAdapter`; admin, host GPU and driver must support it). |
| **Evaluation licence** | The Windows 11 Enterprise evaluation runs 90 days. After that it shuts down every hour, so runs fail at random. | Re-create the VM before day 90 (`Remove-VM`, delete the main checkout's `.local\windows-vm\vm`, run step 3 again; about an hour, unattended). Or the owner uses a licence the organisation already holds for VMs. That is a licensing question for the owner, not checked here. |
| **The host disk** | The VM's disk is a file on the same SATA SSD that saturates under parallel small writes ([known-flakes.md § Windows host-disk limit](../windows/known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host)). A VM run in parallel with host work slows both. | Do not run `test:cov` on the host during a VM run. An NVMe disk for `-VmRoot` would remove it. |
| **Defender inside the guest** | Real-time scanning of `node_modules` and the build output slows `npm ci` and the build. | `-GuestDefenderExclusion` (guest only, off by default). Measure first. |
| **Guest password in the guest registry** | Auto-logon keeps the password in `Winlogon\DefaultPassword` inside the VM, readable by a guest administrator. | Accepted for a throwaway, NAT-only test VM. The host copy is DPAPI-encrypted. Never reuse this password. |
| **A build that differs from the verified one** | Step 3 ran end to end once, on 19 Dec 2026 (Windows 11 Enterprise evaluation 26H2, a Hyper-V Administrators member without admin rights, vTPM added). Its first attempt hit three faults that the scripts now handle ([Troubleshooting](#troubleshooting)). A newer image can bring new ones. | Run step 3 with Hyper-V Manager open in basic mode and watch. |
| **Windows Update inside the guest** | An update can restart the guest between runs, or download during a run. | Restarts while the user is signed in are off. Before a measured run, let updates finish once. |
| **Resources** | Most of the host's CPUs and memory (above) are taken while the VM runs, and the run uses the config's 2 Playwright workers. `ERFANA_E2E_WINDOWS_VM_WORKERS=N` sets another count (`--workers` / `-j` in the arguments wins; ignored with `CI` set). Not 3: the VM has one desktop, so focus tests hold the OS-focus lock exclusive (`e2e/fixtures/osFocusLock.ts`), and in a 3-worker run (19 Dec 2026, 51 min) two workers took turns on it while a third test's shared request waited past the lock's 170 s (`browser-tree-menu.e2e.ts:146`); the owner chose to stay at 2. | `-Cpu` and `-MemoryGB` change the VM at creation; `Set-VM -ProcessorCount … -MemoryStartupBytes …` (VM off) changes it later. |

## Troubleshooting

If a VM build or run fails, find the message below. Each row was seen on 2026-12-19; the scripts handle the first seven since then, so a row that comes back means something changed.

### Building the VM (step 3)

| Symptom | Cause | What to do |
|---|---|---|
| `The boot loader failed` on the console; Setup never starts | The ISO's "Press any key to boot from CD" passed without a key | Turn the VM off, start it, and press a key in the console. The script sends Enter for 15 s (step 3, item 2) |
| `0x80070002` from `Start-ScheduledTask` after the guest restart; the task file is in `System32\Tasks` but the task is gone | A hard reset (`Restart-VM -Force`) lost the Task Scheduler's `TaskCache` entries | Run step 3 again: the script now restarts with `Stop-VM`, `Start-VM`, `Wait-VM -For Heartbeat` |
| `0x8a15005e`, then `winget` asks which source to use | On a fresh evaluation image the `msstore` source fails its certificate check | Run step 3 again: the script installs with `--source winget` |

### During a run

| Symptom | Cause | What to do |
|---|---|---|
| `The VM 'erfana-e2e' did not reach an unlocked desktop within 900 s (last state: no-powershell-direct)` | Seen once; a plain `Start-VM` right after reached the desktop. Cause not found | Run again. If it repeats, look at the console (Hyper-V Manager › Connect, basic mode) |
| `The process cannot access the file … Run.log` | A host read of `Run.log` met a guest write | Update the branch: the guest now writes with a read-write share and retries, and the host skips a clashing poll |
| `spawnSync bash ENOENT` in every browser spec | No `bash` on `PATH`, so the `*.test` certificates are never made | In the VM, `guest-run.ps1` sets it. On the desktop, use the [Git Bash environment](e2e-testing.md#prerequisites) |
| `EPERM` in the frames, open-in-browser and browser-profile-safety specs | Seeding a symlink needs Developer Mode for a non-elevated user | In the VM, step 3 turns it on. On the desktop, the owner turns it on ([build/windows.md § 4](../build/windows.md)); never from these scripts |
| `printf` and quoting errors in the hostile-terminal, logging and open-from-app specs | No `SHELL`, so the app's terminal opened PowerShell | In the VM, `guest-run.ps1` sets it. On the desktop, use the [Git Bash environment](e2e-testing.md#prerequisites) |
| The run stops part-way and a big host job (an Electron build) dies with it | The host ran out of memory: the VM holds the host memory but 16 GB | Do not run a Chromium-sized build and a VM run at the same time |
| file-freshness-content and file-freshness-gaps specs fail in the VM but pass alone | Disk-heavy host work during the run (see [The host disk](#risks)) | Re-run them with the host quiet before treating them as real |

### A test failed in the VM

1. The reports are in `.local\e2e-windows-vm\` of the checkout you ran from: `test-results\` (error context, trace) and `playwright-report\` (`npx playwright show-report .local\e2e-windows-vm\playwright-report`).
2. Check the [flake ledger](flake-ledger.md) and [known-flakes.md](../windows/known-flakes.md) for a VM-only row.
3. Re-run only that test in the VM, a few times (`npm run test:e2e:windows-vm -- --repeat-each=3 <file>:<line>`), then once on the desktop (`npm run test:e2e:windows-vm -- --show <file>:<line>`). Fails in both: a real failure. Fails only in the VM: a VM flake for the ledger.

### Running it from an agent

- A full run takes about an hour. Start it in the background and watch its output: the host prints new `Run.log` lines every 5 s, and each failure is a line that starts with `x` and the test number. A test marked `test.fail` (expected to fail) also prints `x` but counts as passed, so check the spec before you stop a run.
- Stopping the host script does not stop the run in the guest. Stop the guest task, then the VM: `Invoke-Command -VMName erfana-e2e -Credential (Import-Clixml <main checkout>\.local\windows-vm\guest-credential.xml) { Stop-ScheduledTask -TaskName ErfanaE2E-Run }`, then `Stop-VM erfana-e2e`.
- One VM run per machine at a time: every worktree shares the one VM and its `C:\erfana` and `C:\erfana-run`. `scripts/e2e-windows-vm.ps1` holds `vm-run.lock` in the main checkout's `.local\windows-vm\` (a file open with no sharing, so Windows frees it when the run ends, however it ends). A second run stops at once with `Another VM run holds …`; with `ERFANA_E2E_WINDOWS_VM_WAIT_SEC=N` it waits up to N s, checking every 30 s.

## Nightly lane (R-W, engine plan T6)

`scripts/windows-vm/nightly.ps1` runs the full `electron` project in the VM every night, on our own engine (`ERFANA_ENGINE=own`), once per browser engine:

| Set-up | `ERFANA_BROWSER_ENGINE` | What it is |
|---|---|---|
| C1 | `webview` | The target: the `<webview>` page host |
| C2 | `view` | The same binary on the old native page view |

Both use the win32-x64 build `electron-engine.lock.json` pins, so the guest's `npm ci` runs only when develop changes the lock files.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Register [-At 01:30]   # the daily task
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Status                  # green nights in a row
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Run [-Configs C1]        # one night now
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Unregister
```

- **The task:** `-Register` adds the scheduled task `ErfanaE2E-Nightly` for the current user: no admin, and it runs only while that user is signed in (an RDP session left disconnected counts). It is a change on the host, so the owner approves it; an agent in auto mode is refused it.
- **Its own checkout:** `<main checkout>\.local\e2e-nightly\checkout`, a detached worktree that `-Register` creates. `-Run` moves it to `origin/develop` and starts again from that copy, so each night runs that night's scripts. It refuses to run if the checkout has local changes.
- **Waits its turn:** it sets `ERFANA_E2E_WINDOWS_VM_WAIT_SEC` to 4 h, so it waits for a run in progress instead of failing. Do not start a Windows engine build for the same hours: the VM and a Chromium build together run the host out of memory.
- **Results:** `.local\e2e-nightly\<date>\<config>.log`, the reports in `.local\e2e-nightly\<date>\<config>\`, and one line per set-up in `.local\e2e-nightly\ledger.jsonl` (`scripts/windows-vm/nightly-ledger.mjs`). A set-up is green with exit code 0, no failed and no flaky test, and at least one passed; a night is green when every set-up is. T6 is done at 10 green nights in a row.

First night, by hand, 2026-12-22 (a dated record: the lane's first commit on top of `develop` 9e8f64e5): C1 827 passed, 120 failed, 159 skipped in 83 min – the failures are mostly Select mode and pick specs (`browser-pick-mode` 22, `browser-pick-menu` 21, `select-mode-browser` 12, `browser-pick-pointer` 11, `browser-pick-freeze` 9; not yet looked at one by one); C2 944 passed, 3 failed, 159 skipped in 61 min (`browser-webview-defects` ×2, `prompt-submit`, `browser-page-opened-provenance`).

## Files

| File | Runs where | Admin |
|---|---|---|
| `scripts/windows-vm/owner-admin-setup.ps1` | Host, once | Yes |
| `scripts/windows-vm/new-e2e-vm.ps1` | Host, once | No (Hyper-V Administrators) |
| `scripts/windows-vm/vm-common.ps1` | Host (dot-sourced) | No |
| `scripts/windows-vm/guest-provision.ps1` | Guest, task `ErfanaE2E-Provision` | Elevated in the guest |
| `scripts/windows-vm/guest-run.ps1` | Guest, task `ErfanaE2E-Run` | Not elevated |
| `scripts/e2e-windows-vm.ps1` (`npm run test:e2e:windows-vm`) | Host, every run | No |
| `scripts/windows-vm/nightly.ps1`, `nightly-ledger.mjs` | Host, the nightly task `ErfanaE2E-Nightly` | No |
