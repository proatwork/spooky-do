# Shared by the hooks: runs each step quietly and prints a summary line. When a step fails, it
# prints that step's output, then the line that names it, and stops the commit or push.
# `run_steps --progress <hook> …` also prints a line before the first step and one per step, for
# hooks slow enough that silence looks like a hang (pre-push).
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
  names=""
  [ "$progress" = true ] && echo "… $hook: running $# checks"
  for step in "$@"; do
    name=${step#pnpm }
    name=${name%% >*}
    step_started=$(date +%s)
    [ "$progress" = true ] && echo "  … $name"
    if ! sh -c "$step" >"$log" 2>&1; then
      cat "$log"
      rm -f "$log"
      echo "✘ $hook failed at: $name"
      exit 1
    fi
    [ "$progress" = true ] && echo "  ✔ $name ($(($(date +%s) - step_started))s)"
    names="${names:+$names, }$name"
  done
  rm -f "$log"
  echo "✔ $hook passed: $names ($(($(date +%s) - started))s)"
}
