#!/usr/bin/env bash
# Naming check: no links to EteSync's hosted services (etesync.com, etebase.com and their
# subdomains). EteSync is allowed only as attribution (copyright, fork notice, github.com/etesync
# links, changelogs). Deliberate exceptions: `.names-allow`, one `path:regex` per line.
cd "$(git rev-parse --show-toplevel)" || exit 2
pattern='(^|[^a-z0-9.-])([a-z0-9-]+\.)*(etesync|etebase)\.com'
# Tracked files, without submodules (mode 160000), changelogs, licenses and lockfiles
hits=$(git ls-files -s | awk '$1 != "160000" { sub(/^[^\t]*\t/, ""); print }' |
  grep -vE '(^|/)(ChangeLog|CHANGELOG|LICENSE)[^/]*$|\.lock$|(^|/)package-lock\.json$|(^|/)changelogs/|^scripts/check-names\.sh$' |
  tr '\n' '\0' | xargs -0 grep -nIiE "$pattern" -- 2>/dev/null)
if [ -f .names-allow ]; then
  allow=$(grep -vE '^[[:space:]]*(#|$)' .names-allow)
  while IFS= read -r rule; do
    [ -n "$rule" ] || continue
    file=${rule%%:*}; re=${rule#*:}
    hits=$(printf '%s\n' "$hits" | awk -v f="$file" -v re="$re" '{ t = $0; sub(/^[^:]*:[^:]*:/, "", t); split($0, a, ":"); if (a[1] == f && t ~ re) next; print }')
  done <<ALLOW
$allow
ALLOW
fi
hits=$(printf '%s\n' "$hits" | sed '/^$/d')
[ -z "$hits" ] && exit 0
printf '%s\n' "$hits" | awk '{ f = $0; sub(/:.*/, "", f); r = substr($0, length(f) + 2); l = r; sub(/:.*/, "", l); print f ":" l ": " substr(r, length(l) + 2) }'
echo "Naming check failed: no links to EteSync's hosted services (etesync.com, etebase.com); EteSync only as attribution. Fix the link or add 'path:regex' to .names-allow." >&2
exit 1
