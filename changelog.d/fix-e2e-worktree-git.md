### Internal

- **A local Linux Docker e2e run from a git worktree can use `git` again.** A worktree's `.git`
  points into the main clone, outside the folder the container mounts, so `git` failed there and
  the six `file-freshness-latency` timing tests failed with it. `scripts/e2e-linux.sh` now mounts
  the shared git folder read-only at the same path.
