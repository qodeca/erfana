# Windows e2e in a Hyper-V VM

**Status:** plan and scripts, written 2026-12-19. **Not yet run end to end.** Nothing here has created a VM yet; the first real run will find what this text gets wrong. Design approved by the owner: on Windows the e2e suite runs headless in a Hyper-V VM by default, and `--show` runs it natively on the host desktop.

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

1. **`--show`** is taken out of the arguments. With it, the script runs `npm run build:e2e` and `npx playwright test <args>` on the host and stops there.
2. **Default projects:** without a `--project` argument it adds `--project=electron --project=timing --project=perf`, as `npm run test:e2e` does.
3. **VM up:** it starts the VM when it is off (and stops it at the end only if it started it), then waits for an unlocked desktop. "Unlocked" means `explorer.exe` runs for the guest user and `LogonUI.exe` (the sign-in or lock screen) does not.
4. **Repository in:** `git ls-files --cached --others --exclude-standard` lists every file git tracks or would add, and Windows' own `tar.exe` packs them. Ignored files (`signing-secrets.local`, `.env`) never reach the VM. One `Copy-Item -ToSession` copies the tar over PowerShell Direct, which needs no network and no shared folder. In the guest, the old copy in `C:\erfana` is cleared except `node_modules`, `out` and `.lock-hash`, then the tar is unpacked.
5. **Arguments:** the Playwright arguments and the passed-through variables (`CI`, `ERFANA_E2E_MENU_LAYER`, `ERFANA_E2E_BENCH`, `ERFANA_BENCH_LABEL`, `ERFANA_E2E_TRANSCRIPTION`) go into `C:\erfana-run\run.json`, with the `.nvmrc` Node major. JSON carries them, so no shell quoting layer can split or merge an argument.
6. **Run in the desktop session:** the host starts the scheduled task `ErfanaE2E-Run`. PowerShell Direct and SSH sessions have no desktop: an Electron window started from them can never be the foreground window. A task registered with `LogonType Interactive` runs in the auto-logged-on user's desktop session, with that user's normal, non-elevated token, as Erfana runs on a user's PC. The task runs `scripts/windows-vm/guest-run.ps1`, which:
   - installs the nodejs.org Node build of the `.nvmrc` major into `C:\erfana-node`, checked against `SHASUMS256.txt` (as the macOS VM run does),
   - puts Git for Windows' `Git\bin` on `PATH`, because the browser specs make their `*.test` certificates with `bash generate.sh` (the installer adds only `Git\cmd`; without it every browser spec failed on the first VM run),
   - runs `npm ci` only when the `package-lock.json` hash changed,
   - runs `npm run build:e2e`, then `npx playwright test --output=test-results <args>` with `ERFANA_E2E_WINDOWS_VM=1`, and
   - writes every output line to `C:\erfana-run\Run.log` (appending with a share mode that lets the host read, and retrying a write that meets a read) and, last, the exit code to `Run.done.json`.
7. **Live log:** the host reads new lines of `Run.log` every 5 s and prints them, until `Run.done.json` appears (limit 8 h). A read that meets the guest's write is skipped and repeated on the next poll; on the first run one such clash ended the whole run.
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
| **Untested parts** | Not yet run: the WMI key press at the DVD prompt, the vTPM for a Hyper-V Administrators member (not admin), `winget` on a fresh evaluation image, and the window style of the scheduled task. A hidden PowerShell window should not take the foreground, but the first run must confirm it. | Run step 3 once with Hyper-V Manager open in basic mode and watch. Fix the script where it is wrong. |
| **Windows Update inside the guest** | An update can restart the guest between runs, or download during a run. | Restarts while the user is signed in are off. Before a measured run, let updates finish once. |
| **Resources** | Most of the host's CPUs and memory (above) are taken while the VM runs, and the run uses the config's 2 Playwright workers. `ERFANA_E2E_WINDOWS_VM_WORKERS=N` sets another count (`--workers` / `-j` in the arguments wins; ignored with `CI` set). Not 3: the VM has one desktop, so focus tests hold the OS-focus lock exclusive (`e2e/fixtures/osFocusLock.ts`), and in a 3-worker run (19 Dec 2026, 51 min) two workers took turns on it while a third test's shared request waited past the lock's 170 s (`browser-tree-menu.e2e.ts:146`); the owner chose to stay at 2. | `-Cpu` and `-MemoryGB` change the VM at creation; `Set-VM -ProcessorCount … -MemoryStartupBytes …` (VM off) changes it later. |

## Files

| File | Runs where | Admin |
|---|---|---|
| `scripts/windows-vm/owner-admin-setup.ps1` | Host, once | Yes |
| `scripts/windows-vm/new-e2e-vm.ps1` | Host, once | No (Hyper-V Administrators) |
| `scripts/windows-vm/vm-common.ps1` | Host (dot-sourced) | No |
| `scripts/windows-vm/guest-provision.ps1` | Guest, task `ErfanaE2E-Provision` | Elevated in the guest |
| `scripts/windows-vm/guest-run.ps1` | Guest, task `ErfanaE2E-Run` | Not elevated |
| `scripts/e2e-windows-vm.ps1` (`npm run test:e2e:windows-vm`) | Host, every run | No |
