# shellcheck shell=bash disable=SC2034
fail() {
  echo "::error::$1; AI Eval fails closed"
  exit 1
}

read_last_run() {
  [[ "$CONTENT_HASH" =~ ^[0-9a-f]{64}$ ]] || fail "the LLM content hash '$CONTENT_HASH' is malformed"
  [[ "$REF" =~ ^refs/pull/[0-9]+/merge$ ]] || fail "the ref '$REF' is not a pull request merge ref"
  local ran_prefix="ai-eval-ran-$CONTENT_HASH-" listing total listed key pass_key hits
  if ! listing=$(gh api -X GET "repos/$REPO/actions/caches" -f key="$ran_prefix" -f ref="$REF" -F per_page=100 --jq '"\(.total_count) \(.actions_caches | length)", (.actions_caches | sort_by(.created_at) | reverse | .[].key)'); then
    fail "could not list the eval markers of LLM content $CONTENT_HASH"
  fi
  read -r total listed <<< "$(head -n 1 <<< "$listing")"
  [[ "$total" =~ ^[0-9]+$ && "$listed" =~ ^[0-9]+$ ]] || fail "unexpected marker listing for LLM content $CONTENT_HASH"
  [ "$total" -eq "$listed" ] || fail "LLM content $CONTENT_HASH has $total markers, more than one page"
  latest=""
  passed=false
  while IFS= read -r key; do
    [[ "$key" =~ ^ai-eval-ran-$CONTENT_HASH-[0-9]+-[0-9]+$ ]] || fail "unexpected marker key '$key'"
    [ -n "$latest" ] || latest="$key"
  done < <(tail -n +2 <<< "$listing")
  [ -n "$latest" ] || return 0
  run_token="${latest#"$ran_prefix"}"
  pass_key="ai-eval-pass-$CONTENT_HASH-$run_token"
  if ! hits=$(gh api -X GET "repos/$REPO/actions/caches" -f key="$pass_key" -f ref="$REF" --jq "[.actions_caches[] | select(.key == \"$pass_key\")] | length"); then
    fail "could not read the pass marker of LLM content $CONTENT_HASH"
  fi
  [[ "$hits" =~ ^[0-9]+$ ]] || fail "unexpected pass marker answer '$hits' for LLM content $CONTENT_HASH"
  [ "$hits" -eq 0 ] || passed=true
}
