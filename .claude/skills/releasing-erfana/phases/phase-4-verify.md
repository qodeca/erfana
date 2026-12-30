# Phase 4: Verify + publish checkpoint (CRITICAL)

This is the longest phase in the release flow and the only one that gates the final publish step. Three independent cryptographic checks (minisign signature, per-file SHA-256, byte-equal CI digest) must all pass before the operator may approve the publish (`--latest`, or `--prerelease --latest=false` for a beta).

**Pre-condition:** Phase 3 returned successfully — `release.yml` is green for tag `v${VERSION}` and `gh release view` reports a draft. `$RUN_ID` and `$VERSION` are set in the skill's working state.

**Post-condition:** the release is either published (operator approved; a final release as latest, a beta as pre-release), kept as draft (operator deferred), or deleted (operator aborted). Any verification failure aborts before the operator is asked.

## 4.1 Fetch draft state

```bash
gh release view "v${VERSION}" --json isDraft,assets \
  | tee /tmp/release-meta.json
DRAFT=$(jq -r '.isDraft' /tmp/release-meta.json)
if [ "$DRAFT" != "true" ]; then
  echo "FAIL: Release is not a draft — expected a draft produced by release.yml"
  exit 1
fi
```

> **Note**: GitHub draft releases use opaque URLs like `releases/tag/untagged-<hash>` until publish (`--draft=false`). Operators inspecting the URL may briefly mistake this for a misconfigured tag. After publish the URL canonicalises to `releases/tag/v${VERSION}`.

## 4.2 Download SHA256SUMS + every asset

```bash
# I7: capture repo root BEFORE creating the temp dir so we can resolve
# docs/release-pubkey.txt later as an absolute path. A bare relative
# path would otherwise resolve against the temp dir and the gate would
# abort with "no minisign pubkeys extracted".
REPO_ROOT=$(git rev-parse --show-toplevel)
WORK=$(mktemp -d)

# I6: --repo is required because gh release download otherwise reads
# remote.origin.url from the current directory, which is not a git repo
# (we are about to cd into a temp dir). Use --dir for the destination
# instead of cd-ing — keeps cwd context portable across the script.
gh release download "v${VERSION}" --repo qodeca/erfana --pattern '*' --clobber --dir "$WORK"
ls -la "$WORK"
```

> Run the §4.2–§4.5 script via `bash` (not `zsh`) — see SKILL.md preamble "Shell requirement" note. The first `#!` line of any extracted script should be `#!/usr/bin/env bash`.

## 4.3 Verify minisign signature

The dedicated release minisign public keys (PRIMARY active signer + ROTATION standby successor — dual-key per ADR-0003) are published in `docs/release-pubkey.txt` as the canonical source. `docs/security.md` § Release signing mirrors them between fence markers for end-user discovery, and checks.yml Guard 5 fails the build if those **two** copies disagree. `README.md` only links to `docs/release-pubkey.txt` — it publishes no key values, so Guard 5's `README.md` leg (guarded by `if [ -n "$README" ]`) is inert today.

Verification accepts either key (a SHA256SUMS.minisig that verifies under the primary OR the rotation key is valid). This lets the team rotate primary→rotation without re-signing old releases.

```bash
# Every path here is absolute, because §4.2 deliberately never cd's:
#   - I7: $REPO_ROOT (captured before the temp dir was made) resolves the
#     pubkey file. A bare docs/… path would resolve against $WORK — a temp
#     dir with no docs/ subtree — and abort the gate.
#   - The downloaded assets live in $WORK, so a bare "SHA256SUMS" would
#     resolve against the repo root and verify the wrong file (or ENOENT).
PUBKEY_FILE="$REPO_ROOT/docs/release-pubkey.txt"
PRIMARY_PATH="$WORK/release-primary.pub"
ROTATION_PATH="$WORK/release-rotation.pub"

# Extract every base64 minisign pubkey from the canonical file. Lines
# starting with "RW" are minisign pubkey magic; comments and blank lines
# are skipped. We expect exactly two: PRIMARY (first) + ROTATION (second).
#
# I1: portable while-read loop. macOS default shell is zsh, which has no
# `mapfile` (`readarray`) builtin. The loop below works in both bash 3.2+
# and zsh.
PUBKEYS=()
while IFS= read -r line; do
  PUBKEYS+=("$line")
done < <(grep -E '^RW[A-Za-z0-9+/=]+$' "$PUBKEY_FILE")
if [ "${#PUBKEYS[@]}" -lt 1 ]; then
  echo "FAIL: no minisign pubkeys extracted from $PUBKEY_FILE"
  exit 1
fi

# Sanity-validate each extracted key: minisign pubkeys are exactly 56
# characters of base64 starting with "RW" (2-byte algorithm magic +
# 8-byte key ID + 32-byte Ed25519 public key).
for KEY in "${PUBKEYS[@]}"; do
  if [ "${KEY:0:2}" != "RW" ]; then
    echo "FAIL: extracted pubkey does not start with RW magic: $KEY"
    exit 1
  fi
  if [ "${#KEY}" -ne 56 ]; then
    echo "FAIL: extracted pubkey length ${#KEY}, expected 56: $KEY"
    exit 1
  fi
done

PRIMARY="${PUBKEYS[0]}"
ROTATION="${PUBKEYS[1]:-}"

# Try primary first; on failure (verification, not extraction), retry
# under the rotation key. Both must succeed-or-fail loudly so a malformed
# .minisig file cannot silently slip through.
if minisign -V -P "$PRIMARY" -m "$WORK/SHA256SUMS" -x "$WORK/SHA256SUMS.minisig"; then
  echo "minisign verify: OK (PRIMARY key)"
elif [ -n "$ROTATION" ] && minisign -V -P "$ROTATION" -m "$WORK/SHA256SUMS" -x "$WORK/SHA256SUMS.minisig"; then
  echo "minisign verify: OK (ROTATION key — primary may be in flight rotating)"
else
  echo "FAIL: minisign verification failed under both PRIMARY and ROTATION keys"
  exit 1
fi
```

- [ ] At least one pubkey extracted with valid format (RW prefix, 56 chars)
- [ ] `minisign -V` exits 0 under primary OR rotation

## 4.4 Recompute per-asset hashes locally

```bash
ACTUAL="$WORK/SHA256SUMS.local"
# Hash every asset except the sums and its signature themselves.
(cd "$WORK" && for f in *; do
  case "$f" in SHA256SUMS|SHA256SUMS.minisig|SHA256SUMS.local) continue ;; esac
  sha256sum "$f"
done) | sort > "$ACTUAL"

# Compare against the sum list we just verified.
diff <(sort "$WORK/SHA256SUMS") "$ACTUAL" || {
  echo "FAIL: Local hashes differ from signed SHA256SUMS"
  exit 1
}
```

## 4.5 Compare against the `finalize` job's recorded SHA256SUMS

This catches tampering between `finalize` completion and the moment the operator downloads the draft asset. `finalize` publishes the exact bytes of `SHA256SUMS` it signed as a workflow artifact named `sha256sums-digest` (30-day retention). The skill downloads the artifact and byte-compares against the asset on the release.

```bash
# Download finalize's recorded SHA256SUMS as a workflow artifact.
ART_DIR="$WORK/ci-digest"
SKIP_DIGEST_DIFF=0

# --repo is mandatory here for the same reason as §4.2: cwd is a temp dir,
# so gh cannot resolve the repo from remote.origin.url. Mirrors the idiom in
# .github/workflows/release.yml (the package-lock-digest download step).
if ! gh run download "$RUN_ID" --repo qodeca/erfana \
     --name sha256sums-digest --dir "$ART_DIR" 2>"$WORK/digest-err.log"; then
  # Distinguish artifact-expired (>30 days retention) from genuine errors.
  # Measured against gh 2.91.0 on 2026-08-07:
  #   missing/expired artifact on a real run -> "no valid artifacts found to download"
  #   unknown run id                         -> "error fetching artifacts: HTTP 404: Not Found"
  # So HTTP 404 is the RUN-not-found signature, not the artifact-expiry one,
  # and it belongs in the hard-fail branch next to the repo/auth signatures.
  # Anything routed to the degraded gate must carry the artifact-specific wording.
  if grep -qiE 'could not (determine|resolve) .*repos|not a git repository|authentication|HTTP 40[134]' \
       "$WORK/digest-err.log"; then
    echo "FAIL: sha256sums-digest fetch could not resolve the repo or run, or could not authenticate."
    echo "This is NOT artifact expiry — do not accept a degraded gate. Re-check \$RUN_ID and \`gh auth status\`."
    cat "$WORK/digest-err.log" >&2
    exit 1
  fi
  if grep -qiE 'no valid artifacts found to download|expired|no artifact (named|match)|artifact not found' \
       "$WORK/digest-err.log"; then
    echo "WARN: sha256sums-digest artifact unavailable (>30 days retention?)."
    cat "$WORK/digest-err.log" >&2
    # Same wording is emitted when the run simply never uploaded the artifact —
    # e.g. $RUN_ID points at a checks.yml run instead of the release.yml run.
    # Confirm the run is release.yml (`gh run view "$RUN_ID" --json workflowName`)
    # before offering the degraded gate.
    # AskUserQuestion (orchestrator): "Proceed with degraded verification
    # gate? Minisign + per-asset SHA-256 still apply (4.3 + 4.4); only the
    # finalize-recorded digest comparison is skipped." Operator must
    # explicitly acknowledge before continuing.
    DEGRADED_OK="<operator-ack-from-AskUserQuestion>"  # "yes"/"no"
    if [ "$DEGRADED_OK" != "yes" ]; then
      echo "FAIL: operator declined degraded gate"
      exit 1
    fi
    SKIP_DIGEST_DIFF=1
  else
    echo "FAIL: sha256sums-digest fetch failed (non-expiry error)"
    cat "$WORK/digest-err.log" >&2
    exit 1
  fi
fi

# Byte-for-byte comparison (skipped if artifact expired and operator ack'd).
if [ "$SKIP_DIGEST_DIFF" -eq 0 ]; then
  if ! diff -q "$WORK/SHA256SUMS" "$ART_DIR/SHA256SUMS"; then
    echo "FAIL: Draft SHA256SUMS differs from CI-recorded SHA256SUMS"
    diff "$WORK/SHA256SUMS" "$ART_DIR/SHA256SUMS" || true
    exit 1
  fi
fi
```

Why this gate matters: the minisign signature at 4.3 proves the *original* SHA256SUMS was signed by the release key. But after `finalize` publishes, anyone with write access to the repo could use `gh release upload --clobber` to replace `SHA256SUMS` on the draft (and provide a forged minisign replacement if they also held the key). This gate catches that scenario — the workflow artifact is write-once from the run and cannot be substituted without re-running the workflow.

**Artifact expiry**: GitHub workflow artifacts retain for 30 days. Late audits (re-verification of an old release) may find this gate degraded. The 4.3 minisign + 4.4 per-asset SHA-256 gates remain enforceable indefinitely — only the §4.5 substitution-detection gate weakens after 30 days. The skill prompts the operator to explicitly acknowledge degraded operation rather than failing closed for a benign timing condition.

*If any verification step in 4.3–4.5 fails (without operator-ack of the §4.5 degradation): abort. Do not prompt for approval.*

## 4.6 Operator approval — MANDATORY

Only now may the skill prompt the operator. Present:
- Number of assets
- Expected set per `SKILL.md ## Constants` table (2 binaries + 2 = 4 total)
- Verification summary (all green)
- Release URL

Ask via `AskUserQuestion`:

> "All cryptographic verifications passed for v{version}. Publish the release and mark it as latest?" (for a beta: "Publish it as a pre-release?")

| Option | Action |
|--------|--------|
| Publish + mark latest | `gh release edit "v${VERSION}" --draft=false --latest` |
| Publish as beta (`X.Y.Z-beta.N` only; replaces the row above) | `gh release edit "v${VERSION}" --draft=false --prerelease --latest=false` |
| Leave as draft | Skip final edit; instruct operator to publish manually after additional review |
| Abort and delete | `gh release delete "v${VERSION}" --yes --cleanup-tag=false` and exit |

**Confirming the publish.** `gh release view --json isLatest` does **not** work — `isLatest` is a `gh release list` field, not a `gh release view` one, so the call fails with `Unknown JSON field: "isLatest"` regardless of `gh` version (seen on 2.9x during v0.20.0). Confirm with two reads instead:

```bash
gh release view "v${VERSION}" --json url,isDraft,isPrerelease,publishedAt \
  --jq '"url=\(.url) draft=\(.isDraft) prerelease=\(.isPrerelease) published=\(.publishedAt)"'
gh api repos/qodeca/erfana/releases/latest --jq '"latest_tag=\(.tag_name) draft=\(.draft)"'
```

For a beta, expect `prerelease=true`, and `latest_tag` still names the last final release.

The draft's URL is an opaque `releases/tag/untagged-<hash>` until publish; after `--draft=false` it canonicalises to `releases/tag/v${VERSION}`.

## Checkpoint 4.A

- [ ] Operator explicitly chose Publish or Leave-as-draft
- [ ] Release visibility matches operator's choice
