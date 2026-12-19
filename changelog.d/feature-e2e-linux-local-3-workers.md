### Internal

- **A local Linux Docker e2e run uses 3 workers on a machine with 8 or more CPUs.** A full
  `electron` run took 19.5 instead of 26.3 minutes, with every test passing. CI keeps 2.
  `ERFANA_E2E_LINUX_WORKERS=N` or `--workers` sets another count.
