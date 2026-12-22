<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o. -->

# E12 rebuild-and-compare: feasibility on the Windows box

[PLAN.md](PLAN.md) row E12 (plan task [01 T20](plan/01-engine-and-build.md)) rebuilds the Linux x64 engine of the release candidate on a second machine and compares the patched tree hash and a `diffoscope` report of the zip. The plan named WSL2 on the Windows box as that machine, with feasibility not verified. This record is the feasibility check only: no rebuild ran.

**Result:** WSL2 is not the right place. A Linux x64 guest in Hyper-V on the same box is. It needs no admin step, and Chromium's own advice points to it. The rebuild itself is still to do.

## What was checked (2026-12-22, Windows host)

| Check | Result | How |
|---|---|---|
| WSL installed | **No.** `wsl.exe --status` says the Windows Subsystem for Linux is not installed and points to `wsl.exe --install` | MEASURED |
| Can the agent turn WSL on | **No.** Reading the `Microsoft-Windows-Subsystem-Linux` and `VirtualMachinePlatform` features needs elevation; `wsl --install` needs an administrator and may need a restart. The agent does not change host settings | MEASURED (elevation error) |
| Chromium on WSL2 | **Not supported.** A Chromium developer answered a WSL2 build failure (no `cpufreq` folder) with "WSL2 is not a supported configuration for building or running Chromium" and advised a real Linux install in VirtualBox or Hyper-V – <https://groups.google.com/a/chromium.org/g/chromium-dev/c/B3cEC994Aes> (2021; no newer statement found) | SOURCED |
| Chromium's Linux build host | Ubuntu is the supported build distro (the build infrastructure runs 22.04) – <https://chromium.googlesource.com/chromium/src/+/refs/tags/147.0.7727.116/docs/linux/build_instructions.md> | SOURCED |
| Hyper-V on this box | **Works for this user without admin** (member of Hyper-V Administrators): the e2e VM `erfana-e2e` runs here every day ([e2e-windows-vm.md](../testing/e2e-windows-vm.md)) | MEASURED |
| Room for a Linux build guest | Host: Intel Xeon W-2295, 36 logical CPUs, 64 GB RAM, 592 GB free on C:. The e2e VM takes 32 CPUs and 40 GB while it runs (static memory) | MEASURED (`Get-VMHost`, `Get-VM`, `Get-PSDrive`) |

## What follows for E12

1. **Machine:** an Ubuntu 22.04 x64 guest in Hyper-V on the Windows box, its source and build on the guest's own disk. It is a second machine for the compare: different hardware and host from the Linux builder that makes the published zip.
2. **Not at the same time as the e2e VM or a Windows engine build.** With static memory the e2e VM holds 40 GB; the build guest needs most of the rest, and a Chromium-sized build plus a VM run already ran the host out of memory once ([e2e-windows-vm.md § During a run](../testing/e2e-windows-vm.md#during-a-run)). The nightly lane (T6) and the rebuild take turns.
3. **Run:** the build repo's Linux script (`build/build-linux.sh`) with the candidate's ref and rev, `--no-upload`; then compare the checkout step's patched tree hash with the published `BUILD-INFO-linux-x64.json`, and run `diffoscope` on the two `electron-*-linux-x64.zip` files. The record lists byte-equal, or each class of difference with its explanation (plan T20).
4. **Time:** plan estimate 6–10 h machine time (not measured here). The first clean Linux build on the Linux box is the better guide once E10 records it.

Open before the rebuild can start: the release candidate (E9) must exist; the guest has to be built (unattended Ubuntu install, the same way as [new-e2e-vm.ps1](../../scripts/windows-vm/new-e2e-vm.ps1) builds the Windows guest).
