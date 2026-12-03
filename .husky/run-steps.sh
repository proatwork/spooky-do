# Shared by the hooks: runs each step quietly and prints a summary line. When a step fails, it
# prints that step's output, then the line that names it, and stops the commit or push.
# `run_steps --progress <hook> …` also prints a line before the first step and one per step, for
# hooks slow enough that silence looks like a hang (pre-push). In that mode it also shows each
# Vitest test file as it finishes, with its package (needs `--reporter=tree` on the test step).
# `pnpm -r` runs packages in parallel and prefixes each line with `<package> test:`; the filter
# turns that prefix into the package name at the start of the line.
run_steps() {
  progress=false
  if [ "$1" = "--progress" ]; then
    progress=true
    shift
  fi
  hook=$1
  shift
  started=$(date +%s)
  log=$(mktemp)
  status=$(mktemp)
  names=""
  [ "$progress" = true ] && echo "… $hook: running $# checks"
  for step in "$@"; do
    name=${step#pnpm }
    name=${name%% >*}
    name=${name%% --reporter*}
    step_started=$(date +%s)
    if [ "$progress" = true ]; then
      echo "  … $name"
      { sh -c "$step" 2>&1; echo $? >"$status"; } | tee "$log" | awk -v root="$PWD/" '
        { line = $0; pkg = ""; if (match(line, /^[^ ]+ test: /)) { pkg = substr(line, 1, RLENGTH - 7) " "; line = substr(line, RLENGTH + 1) } }
        line ~ /^ RUN  v/ && pkg == "" { p = $NF; sub(root, "", p); print "    " p; fflush(); next }
        line ~ /^ [^ ]+ [^ ]+ \([0-9]+ tests?[ |)]/ { print "    " pkg substr(line, 2); fflush() }'
    else
      sh -c "$step" >"$log" 2>&1 && echo 0 >"$status" || echo $? >"$status"
    fi
    if [ "$(cat "$status")" != 0 ]; then
      cat "$log"
      rm -f "$log" "$status"
      echo "✘ $hook failed at: $name"
      exit 1
    fi
    [ "$progress" = true ] && echo "  ✔ $name ($(($(date +%s) - step_started))s)"
    names="${names:+$names, }$name"
  done
  rm -f "$log" "$status"
  echo "✔ $hook passed: $names ($(($(date +%s) - started))s)"
}
