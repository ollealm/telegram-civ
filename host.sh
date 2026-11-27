#!/bin/bash
# Runs one RulerHost with plain java. Usage: host.sh <dataDir> [port]   (rebuild first with: host.sh --build)
# Plain bash, so it runs the same on macOS and Linux (the always-on Linux host has no zsh). host.sh --java-home prints the JDK it uses.
cd "$(dirname "$0")" || exit 1
# JDK 21: Homebrew's on macOS as before; elsewhere JAVA_HOME if it is set, else mise's temurin-21, else the java on the PATH
if [[ -x /opt/homebrew/opt/openjdk@21/bin/java ]]; then export JAVA_HOME=/opt/homebrew/opt/openjdk@21
elif [[ -z "$JAVA_HOME" ]]; then
  found=$(mise where java@temurin-21 2>/dev/null) || found=""
  [[ -n "$found" ]] || { found=$(command -v java) && found=$(cd "$(dirname "$(readlink -f "$found")")/.." && pwd); }
  [[ -n "$found" && -x "$found/bin/java" ]] || { echo "host.sh: no JDK 21 found - set JAVA_HOME"; exit 1; }
  export JAVA_HOME="$found"
fi
[[ "$1" == "--java-home" ]] && { echo "$JAVA_HOME"; exit 0; }
if [[ "$1" == "--build" || ! -s data/classpath.txt ]]; then
  mkdir -p data
  # A failed compile fails the build (2026-11-08: stderr went to /dev/null and the script exited 0 on a Kotlin error)
  out=$(cd unciv && ./gradlew desktop:rulerClasspath --console=plain -q 2>&1) || { echo "$out" | tail -40; echo "host.sh: the build failed"; exit 1; }
  echo "$out" | grep "^CLASSPATH=" | cut -d= -f2- > data/classpath.txt
  [[ -s data/classpath.txt ]] || { echo "$out" | tail -20; echo "host.sh: no classpath came out of the build"; exit 1; }
  [[ "$1" == "--build" ]] && exit 0
fi
DATA="${1:-$PWD/data/game}"; PORT="${2:-8765}"
mkdir -p "$DATA"
# Each host runs from its own copy of the compiled classes: the JVM loads classes lazily, so a rebuild under a running host
# would otherwise feed it new inner classes mid-game (NoClassDefFoundError killed a league that way on 2026-09-23). Everything
# gradle builds under unciv/ is copied - core.jar included - while the library jars in the gradle cache never change.
SNAP="$DATA/classes"; rm -rf "$SNAP"; mkdir -p "$SNAP"
CP=""; n=0
IFS=: read -r -a entries < data/classpath.txt
for entry in "${entries[@]}"; do
  if [[ "$entry" == */unciv/*/build/* ]]; then
    # A build directory that does not exist yet stays off the classpath: if a later build made it, the host would load from it live
    [[ -e "$entry" ]] || continue
    n=$((n + 1)); copy="$SNAP/$n"; [[ "$entry" == *.jar ]] && copy="$copy.jar"
    cp -R "$entry" "$copy"; CP="$CP:$copy"
  else CP="$CP:$entry"; fi
done
cd unciv/android/assets && exec "$JAVA_HOME/bin/java" -cp "${CP#:}" com.unciv.app.desktop.ruler.RulerHost "$DATA" "$PORT"
