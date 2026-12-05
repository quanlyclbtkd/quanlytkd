#!/usr/bin/env bash
set -euo pipefail

if (( $# < 4 )); then
    printf 'Usage: bash %s R15_PACKAGE HOLD_SOURCE RESTORED_R15_PARENTS OUTPUT [smoke|logic|coverage|mobile|regressions|all]\n' "$0" >&2
    exit 2
fi

stage="$(cd "$(dirname "$0")/../.." && pwd -P)"
base="$(cd "$1" && pwd -P)"
hold="$(cd "$2" && pwd -P)"
restored="$(cd "$3" && pwd -P)"
mkdir -p "$4"
out="$(cd "$4" && pwd -P)"
scope="${5:-smoke}"
case "$scope" in smoke|logic|coverage|mobile|regressions|all) ;; *) exit 2 ;; esac

export A9R18_R15_LOCAL_TRIAL=exact-loopback A9R18_R15_BASE_ROOT="$restored/r14/production-source"
export R14_R4_CACHE_PREDECESSOR="$A9R18_R15_BASE_ROOT"
export A9R18_R15_1_BASE_ROOT="$base/production-source" A9R18_R15_1_HOLD_ROOT="$hold"
previous="$restored/r14-parents/chain"
older="$previous/older/older"
export R82_PARENT="$previous/older/r81"
export QUARTER_CHAIN="$older/r8-main/continuation/A9R18_R14_R7_CONTINUATION"
source "$R82_PARENT/continuation/set-authority.sh" "$older/r8-main/production-source" "$older/r8-prior" "$QUARTER_CHAIN"
export A9R18_R14_R8_2_TEST_AUTHORITY=exact-loopback A9R18_R14_R8_2_R8_1_ROOT="$R82_PARENT/production-source"
export A9R18_R14_R8_2_COVERAGE_TEST_AUTHORITY=exact-loopback A9R18_R14_R8_2_COVERAGE_PARENT_ROOT="$previous/r82/production-source"
export A9R18_R14_R8_2_REPORT_CLOSURE_TEST_AUTHORITY=exact-loopback
export A9R18_R14_R8_2_REPORT_CLOSURE_PARENT_ROOT="$restored/r14-parents/pinned/production-source"
export R823_EXTENDED_WORKBOOK=1 R824_FULL_WORKBOOK=1 R824_PROFILE_ACCEPTANCE=1
export R824_REPORT_PROOF="$out/reports/proof.json" R824_BUSINESS_PROOF="$out/business/proof.json"

cd "$stage"
node --input-type=module -e 'import {verifyR15Authority} from "./tools/r15-cancellation/test-authority.mjs"; console.log(verifyR15Authority(process.cwd()).manifest.runtimeSHA256)'
node tools/check-root-public-parity.mjs > "$out/parity.json"
node tools/r15-cancellation/contracts.mjs "$out/contracts.json"
node tools/r151-exam/quarter-coverage.mjs "$stage" "$out/quarter-coverage.json"
node tools/r151-exam/late-profiles.mjs "$A9R18_R15_1_BASE_ROOT" red "$out/late-red.json"
node tools/r151-exam/late-profiles.mjs "$stage" green "$out/late-green.json"
if [[ "$scope" == smoke || "$scope" == logic ]]; then exit; fi

export R15_LOOPBACK_GUARD="$out/loopback.so"
cc -O2 -fPIC -shared "$base/continuation/loopback.c" -o "$R15_LOOPBACK_GUARD" -ldl
project=demo-exam-usability-r13-browser
browser="$stage/tools/r15-cancellation/browser.mjs"
run() {
    local lane="$1" target="$2" demo="$3" result=0
    shift 3
    bash "$base/continuation/run-emulator-safe.sh" "$target" "$stage" "$demo" "$out/$lane" "$@" || result=$?
    printf '%s\t%s\n' "$lane" "$result" >> "$out/status.tsv"
    return "$result"
}

if [[ "$scope" == coverage || "$scope" == all ]]; then
    export R151_REAL_CLOCK=1 R151_NARROW_ROUTE=1
    R151_BROWSER=coverage R15Q_RED=1 run hold-red "$hold" "$project" node "$browser" candidate "$out/hold-red/proof.json"
    for scenario in tail middle tail-unavailable; do
        R151_BROWSER=coverage R15Q_SCENARIO="$scenario" run "coverage-$scenario" "$stage" "$project" \
            node "$browser" candidate "$out/coverage-$scenario/proof.json"
    done
    for scenario in timeout account; do
        R151_BROWSER=coverage R15Q_SCENARIO="$scenario" R151_PROFILES=100 run "$scenario-browser" "$stage" "$project" \
            node "$browser" candidate "$out/$scenario-browser/proof.json"
    done
    R151_BROWSER=coverage R15Q_SCENARIO=tail R15Q_XLSX=1 run coverage-workbook "$stage" "$project" \
        node "$browser" candidate "$out/coverage-workbook/proof.json"
fi

if [[ "$scope" == mobile || "$scope" == all ]]; then
    export R151_REAL_CLOCK=1 R151_NARROW_ROUTE=1 R15Q_VERIFY_COUNTS=1
    R151_BROWSER=late run late-browser "$stage" "$project" node "$browser" candidate "$out/late-browser/proof.json"
    for size in 100 1500; do
        for delay in 0 120; do
            for width in 320 390 430; do
                lane="mobile-$size-$width-$delay"
                R151_BROWSER=scale R151_PROFILES="$size" R151_WIDTH="$width" R151_DELAY="$delay" \
                    run "$lane" "$stage" "$project" node "$browser" candidate "$out/$lane/proof.json"
            done
        done
        lane="long-poll-$size"
        R151_BROWSER=scale R151_LONG_POLL=1 R151_PROFILES="$size" R151_WIDTH=390 R151_DELAY=120 R15Q_SKIP_INTERACTIONS=1 \
            run "$lane" "$stage" "$project" node "$browser" candidate "$out/$lane/proof.json"
    done
fi

if [[ "$scope" == regressions || "$scope" == all ]]; then
    run rules "$stage" demo-a9r18-r15-rules node tools/r15-cancellation/rules-emulator.mjs "$out/rules/proof.json"
    run ui "$stage" "$project" node "$browser" candidate "$out/ui/proof.json" "$A9R18_R15_BASE_ROOT"
    run coverage-history "$stage" "$project" node tools/r823-financial-closure/coverage-emulator.mjs "$out/coverage-history/proof.json"
    run finance-red "$A9R18_R15_BASE_ROOT" "$project" node "$stage/tools/r824-report-closure/finance-red-green.mjs" \
        "$A9R18_R14_R8_2_REPORT_CLOSURE_PARENT_ROOT" red "$out/finance-red/proof.json"
    run finance "$stage" "$project" node tools/r824-report-closure/finance-red-green.mjs "$stage" green "$out/finance/proof.json"
    run reports "$stage" "$project" node tools/exam-financial-authority-r14-r8-2/report-browser.mjs candidate "$out/reports/proof.json"
    run business "$stage" "$project" node tools/r824-report-closure/browser-regression.mjs "$out/business/proof.json" business
    run allocation "$stage" "$project" node tools/r824-report-closure/browser-regression.mjs "$out/allocation/proof.json" allocation
    INVENTORY_R11_OUTPUT="$out/inventory/result" run inventory "$stage" demo-a9r18-inventory-r11 npm run check:inventory-stock-emulator-r1-1
    V11_BROWSER_OUTPUT="$out/attendance/result" run attendance "$stage" demo-a9r15-native-browser node tools/a9r15/attendance.browser.emulator.mjs
    export LD_PRELOAD="$R15_LOOPBACK_GUARD"
    npm run check > "$out/default.log" 2>&1
fi
