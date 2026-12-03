# Shared by the hooks: runs each step quietly and prints one summary line. When a step fails, it
# prints that step's output, then the line that names it, and stops the commit or push.
run_steps() {
  hook=$1
  shift
  started=$(date +%s)
  log=$(mktemp)
  names=""
  for step in "$@"; do
    name=${step#pnpm }
    name=${name%% >*}
    if ! sh -c "$step" >"$log" 2>&1; then
      cat "$log"
      rm -f "$log"
      echo "✘ $hook failed at: $name"
      exit 1
    fi
    names="${names:+$names, }$name"
  done
  rm -f "$log"
  echo "✔ $hook passed: $names ($(($(date +%s) - started))s)"
}
