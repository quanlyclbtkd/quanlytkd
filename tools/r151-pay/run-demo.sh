#!/usr/bin/env bash
set -euo pipefail

src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
package_root="$(dirname "$src")"
: "${R15_FIRESTORE_JAR:?Set R15_FIRESTORE_JAR to the verified v1.21.0 JAR}"
test -d "$src/node_modules"
scratch="$(mktemp -d)"
unzip -q "$package_root/test-inputs/R15_BASE.zip" -d "$scratch/r15"
export R15_LOOPBACK_GUARD="$scratch/loopback.so"
cc -O2 -fPIC -shared "$scratch/r15/continuation/loopback.c" -o "$R15_LOOPBACK_GUARD" -ldl
printf 'Demo URL %s\nDemo logs %s\n' 'http://127.0.0.1:4173' "$scratch/demo"
bash "$scratch/r15/continuation/run-emulator-safe.sh" "$src" "$src" demo-a9r18-r151-check \
    "$scratch/demo" node tools/r151-pay/demo-local.mjs
