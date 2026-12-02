"""Real Chromium tests for both actual overdue-filter render routes."""

import argparse
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import threading

from playwright.sync_api import expect, sync_playwright


WIDTHS = (320, 390, 430)
ROUTES = ("static", "fallback")
NAME = re.compile(r"Bộ lọc nợ", re.IGNORECASE)
FUNCTIONS = ("getDebtOverdueFilterValue", "ensureDebtOverdueFilterUI", "bindDebtOverdueFilter")
SELECT = "#debtOverdueFilter"
OPTIONS = ["all", "2", "3"]
INVALIDATION = ["students.debtList", "debt-overdue-filter-change"]
NEGATIVES = {
    "N01": ("static", "ACCESSIBLE_NAME"),
    "N02": ("static", "ACCESSIBLE_NAME"),
    "N03": ("fallback", "ACCESSIBLE_NAME"),
    "N04": ("static", "SELECT_UNIQUENESS"),
    "N05": ("static", "NATIVE_LABEL_ASSOCIATION"),
    "N06": ("static", "EXACT_CHANGE_INVOCATION"),
    "N07": ("static", "OPTIONS_CHANGED"),
    "N08": ("static", "INVALIDATION_TARGET"),
}


class ContractError(AssertionError):
    def __init__(self, code, witness=None):
        super().__init__(code, witness)
        self.code = code
        self.witness = witness


def require(ok, code, witness=None):
    if not ok:
        raise ContractError(code, witness)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def extract(root):
    text = (root / "js/modules/students.js").read_bytes().decode()
    result = {}
    for name in FUNCTIONS:
        pattern = rf"^window\.{name} = function {name}\(\) \{{\r?\n[\s\S]*?^\}};"
        matches = list(re.finditer(pattern, text, re.M))
        require(len(matches) == 1, "SOURCE_FUNCTION_UNIQUE", name)
        result[name] = matches[0].group()
    return result


class LoopbackHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self' data:; script-src 'none'; "
                         "style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-src 'none';")
        super().end_headers()

    def log_message(self, *_):
        pass


SET_VISIBLE = """() => {
    document.querySelector('#loginOverlay')?.style.setProperty('display','none');
    for (const item of document.querySelectorAll('.tab-content.active')) item.classList.remove('active');
    document.querySelector('#tab_debt').classList.add('active');
    for (const item of document.querySelectorAll('.app-container,#filterArea,#tab_debt')) {
        item.style.removeProperty('display');
        if (getComputedStyle(item).display === 'none') item.style.setProperty('display','block');
    }
}"""


def mount(page, functions, route, mutation):
    if route == "fallback":
        page.locator(SELECT).evaluate("(select) => select.parentElement.remove()")
    source = dict(functions)
    if mutation == "N03":
        source["ensureDebtOverdueFilterUI"] = source["ensureDebtOverdueFilterUI"].replace(
            ' for="debtOverdueFilter"', "", 1)
    if mutation == "N06":
        source["bindDebtOverdueFilter"] = source["bindDebtOverdueFilter"].replace(" || el.__debtOverdueBound", "", 1)
    if mutation == "N08":
        source["bindDebtOverdueFilter"] = source["bindDebtOverdueFilter"].replace(
            "'students.debtList'", "'students.activeList'", 1)
    page.evaluate("""() => {
        window.__fixture = {calls:[], legacy:[], reads:[], writes:[], listeners:[], registrations:0, invocations:0};
        window.__store = {clubId:'fixture-club', userRole:'admin', _dataVersion:10};
        window.invalidateList = (...args) => window.__fixture.calls.push(args);
        window.invalidateStudents = (...args) => window.__fixture.legacy.push(args);
        const apiGroups = {reads:['getDoc','getDocs'], writes:['addDoc','setDoc','updateDoc','deleteDoc','writeBatch','runTransaction'], listeners:['onSnapshot']};
        window._fb_init = Object.fromEntries(Object.entries(apiGroups).flatMap(([group,names]) => names.map(name => [
            name, (...args) => {window.__fixture[group].push(name); throw Error('Unexpected filter-owned SDK call: '+name);}
        ])));
        const native = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function(type, callback, options) {
            if (this.id !== 'debtOverdueFilter' || type !== 'change') return native.call(this,type,callback,options);
            window.__fixture.registrations++;
            return native.call(this,type,function(...args) {
                window.__fixture.invocations++;
                return callback.apply(this,args);
            },options);
        };
    """ + "\n".join(source.values()) + """
        for (let i=0;i<4;i++) window.ensureDebtOverdueFilterUI();
        for (let i=0;i<4;i++) window.bindDebtOverdueFilter();
    }""")
    if mutation in {"N01", "N02", "N04", "N05", "N07"}:
        page.locator(SELECT).evaluate("""(node, mutation) => {
            const label=node.parentElement.querySelector('label');
            if (mutation==='N01') label.removeAttribute('for');
            if (mutation==='N02') label.htmlFor='wrong-debt-id';
            if (mutation==='N04') node.after(node.cloneNode(true));
            if (mutation==='N05') label.after(label.cloneNode(true));
            if (mutation==='N07') node.options[1].value='unexpected';
        }""", mutation)


def ax_tree(cdp, selector):
    doc = cdp.send("DOM.getDocument")["root"]["nodeId"]
    node = cdp.send("DOM.querySelector", {"nodeId": doc, "selector": selector})["nodeId"]
    tree = cdp.send("Accessibility.getPartialAXTree", {"nodeId": node, "fetchRelatives": False})["nodes"]
    require(len(tree) == 1 and not tree[0]["ignored"], "ACCESSIBILITY_TREE_MISSING", selector)
    return tree[0]


def control_geometry(page):
    return page.evaluate("""() => {
        function box(item) {
            const r = item.getBoundingClientRect(), css = getComputedStyle(item);
            return {x:r.x, y:r.y, right:r.right, bottom:r.bottom,width:r.width,height:r.height,
                visible:css.visibility==='visible' && css.display!=='none' && r.width>0 && r.height>0,
                className:item.className, tabIndex:item.tabIndex};
        }
        const ids=['filterBranch','filterMonth','debtOverdueFilter'];
        const controls=ids.map(id=>({id,count:document.querySelectorAll('#'+id).length,
            ...box(document.getElementById(id))}));
        const overlaps=controls.flatMap((a,i)=>controls.slice(i+1).flatMap(b=>
            a.x<b.right&&a.right>b.x&&a.y<b.bottom&&a.bottom>b.y ? [[a.id,b.id]] : []));
        const select=document.getElementById('debtOverdueFilter');
        const label=select.parentNode.querySelector('label');
        return {controls, overlaps, viewportWidth:innerWidth,
            pageScrollWidth:document.documentElement.scrollWidth, label:box(label),
            visibleLabels:select.parentNode.querySelectorAll('label').length,
            optionValues:[...select.options].map(o=>o.value),
            optionTexts:[...select.options].map(o=>o.textContent.trim()),
            selected:select.value};
    }""")


def exercise_change(page):
    snapshots = []
    control = page.locator(SELECT)
    for turn, (value, expected) in enumerate(zip(("2", "3", "all"), (2, 3, 0)), 1):
        page.evaluate("() => {window.__debtRenderLimit=123;}")
        control.select_option(value)
        row = page.evaluate("""() => ({
            getter: window.getDebtOverdueFilterValue(), storeFilter:window.__store._debtOverdueFilter,
            dataVersion:window.__store._dataVersion, renderLimit:window.__debtRenderLimit,
            ...JSON.parse(JSON.stringify(window.__fixture))
        })""")
        require(row["registrations"] == 1 and row["invocations"] == turn and len(row["calls"]) == turn
                and row["dataVersion"] == 10 + turn, "EXACT_CHANGE_INVOCATION", row)
        require(not row["legacy"] and row["calls"][-1] == INVALIDATION, "INVALIDATION_TARGET", row)
        require((row["getter"], row["storeFilter"], row["renderLimit"]) == (expected, value, 50),
                "FILTER_STATE_MISMATCH", row)
        require(not any(row[k] for k in ("reads", "writes", "listeners")), "FILTER_OWNED_SDK_IO", row)
        snapshots.append(row)
    page.evaluate("() => {delete window.invalidateList;}")
    control.select_option("2")
    legacy = page.evaluate("() => ({...window.__fixture,dataVersion:window.__store._dataVersion})")
    require(legacy["legacy"] == [[INVALIDATION[1]]] and len(legacy["calls"]) == 3 and legacy["invocations"] == 4
            and legacy["dataVersion"] == 14, "LEGACY_INVALIDATION_MISMATCH", legacy)
    page.evaluate("() => {delete window.__store; window.__debtRenderLimit=123;}")
    control.select_option("3")
    no_store = page.evaluate("() => ({...window.__fixture,getter:window.getDebtOverdueFilterValue(),limit:window.__debtRenderLimit})")
    require(no_store["legacy"] == [[INVALIDATION[1]], [INVALIDATION[1]]] and no_store["invocations"] == 5
            and no_store["getter"] == 3 and no_store["limit"] == 50, "NO_STORE_PATH_MISMATCH", no_store)
    require(not any(no_store[k] for k in ("reads", "writes", "listeners")), "FILTER_OWNED_SDK_IO", no_store)
    return {"transitions": snapshots, "legacyFallback": legacy, "noStore": no_store}


def probe(context, url, functions, width, route, baseline=False, mutation=None, screenshot_dir=None):
    page = context.new_page()
    browser_errors = []
    page.on("pageerror", lambda error: browser_errors.append(str(error)))
    try:
        response = page.goto(url, wait_until="load")
        require(response and response.ok, "LOOPBACK_RESPONSE_MISSING")
        page.evaluate(SET_VISIBLE)
        initial_element = page.locator(SELECT).element_handle()
        mount(page, functions, route, mutation)
        control = page.locator(SELECT)
        require(control.count() == 1, "SELECT_UNIQUENESS", control.count())
        if route == "static":
            require(initial_element.evaluate("(node) => node === document.getElementById(node.id)"),
                    "STATIC_FALLBACK_REPLACED_SELECTOR")
        cdp = context.new_cdp_session(page)
        ax = ax_tree(cdp, SELECT)
        name = ax.get("name", {}).get("value", "")
        try:
            expect(control).to_have_accessible_name("" if baseline else NAME, timeout=1000)
        except AssertionError as error:
            raise ContractError("ACCESSIBLE_NAME", {"name": name, "assertion": str(error)}) from error
        require((name == "") if baseline else bool(NAME.search(name)), "ACCESSIBLE_NAME", name)
        tree = control.aria_snapshot()
        association = control.evaluate("""(select) => ({
            count:select.labels.length, labelTargetsSelect:[...select.labels].every(label => label.control===select),
            matchesFor:document.querySelectorAll('label[for="debtOverdueFilter"]').length
        })""")
        require(association["count"] == association["matchesFor"] == (0 if baseline else 1)
                and association["labelTargetsSelect"], "NATIVE_LABEL_ASSOCIATION", association)
        geometry = control_geometry(page)
        require(geometry["optionValues"] == OPTIONS and geometry["selected"] == "all", "OPTIONS_CHANGED", geometry)
        require(not geometry["overlaps"] and geometry["visibleLabels"] == 1 and geometry["label"]["visible"]
                and all(row["visible"] and row["count"] == 1 for row in geometry["controls"]),
                "MOBILE_LAYOUT_CONTROLS", geometry)
        peer_trees = {}
        for selector in ("#filterBranch", "#filterMonth"):
            node = ax_tree(cdp, selector)
            require(bool(node.get("name", {}).get("value")), "PEER_ACCESSIBLE_NAME", node)
            peer_trees[selector] = {"chromiumRole": node["role"]["value"], "computedName": node["name"]["value"],
                                    "ariaSnapshot": page.locator(selector).aria_snapshot()}
        for item in geometry["controls"]:
            page.locator("#" + item["id"]).focus()
            require(page.locator("#" + item["id"]).evaluate("(node) => node===document.activeElement"),
                    "PEER_CONTROL_FOCUS", item["id"])
        # Start sequential focus just before the actual select; no replacement or click shim.
        page.locator("#loginOverlay").evaluate("(node) => {node.tabIndex=-1;}")
        page.evaluate("""() => {
            const marker=document.createElement('button');
            marker.id='fixture-tab-start';
            marker.style='position:absolute;width:1px;height:1px;';
            const select=document.getElementById('debtOverdueFilter');
            select.before(marker); marker.focus();
        }""")
        page.keyboard.press("Tab")
        tab_focus = control.evaluate("(node) => document.activeElement === node")
        require(tab_focus, "KEYBOARD_FOCUS")
        page.locator("#fixture-tab-start").evaluate("(node) => node.remove()")
        label_focus = None
        if not baseline:
            control.evaluate("(node) => node.blur()")
            page.locator('label[for="debtOverdueFilter"]').click()
            label_focus = control.evaluate("(node) => document.activeElement === node")
            require(label_focus, "NATIVE_LABEL_FOCUS")
        if screenshot_dir:
            page.screenshot(path=screenshot_dir / f"{route}-{width}.png", animations="disabled")
        behavior = exercise_change(page)
        require(not browser_errors, "BROWSER_SCRIPT_ERROR", browser_errors)
        return {"width": width, "route": route, "status": "RED_REPRODUCED" if baseline else "PASS",
                "actualAccessibleName": name, "playwrightAccessibleNameAsserted": True, "ariaSnapshot": tree,
                "axTreeNode": ax, "peerAccessibility": peer_trees, "association": association, "layout": geometry, "tabFocus": tab_focus,
                "labelActivationFocus": label_focus, "fallbackExecuted": route == "fallback",
                "behavior": behavior}
    finally:
        page.close()


def no_op_paths(context, url, functions):
    results = []
    for key, locator in (("no-debt-container", "#tab_debt"), ("no-table-wrapper", "#tab_debt .bg-white.rounded-xl")):
        page = context.new_page()
        try:
            page.goto(url, wait_until="load")
            if key == "no-table-wrapper":
                page.locator(SELECT).evaluate("(select) => select.parentElement.remove()")
            require(page.locator(locator).count() == 1, "FIXTURE_TARGET_NOT_UNIQUE", locator)
            page.locator(locator).evaluate("(node) => node.remove()")
            page.evaluate("() => {" + functions["ensureDebtOverdueFilterUI"] +
                          "for(let i=0;i<4;i++) window.ensureDebtOverdueFilterUI();}")
            require(page.locator(SELECT).count() == 0, "FALLBACK_NO_OP_REGRESSION", key)
            results.append({"path": key, "selectCount": 0, "status": "PASS"})
        finally:
            page.close()
    return results


def run(args):
    functions = extract(args.root)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(LoopbackHandler, directory=str(args.root)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/index.html"
    rows, negative_results = [], []
    try:
        with sync_playwright() as api:
            browser = api.chromium.launch(executable_path=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE"),
                                          args=["--no-sandbox", "--disable-background-networking"])
            for width in WIDTHS:
                with browser.new_context(viewport={"width": width, "height": 844}, is_mobile=True) as context:
                    for route in ROUTES:
                        rows.append(probe(context, url, functions, width, route, args.baseline, screenshot_dir=args.screenshots))
            with browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True) as context:
                no_ops = no_op_paths(context, url, functions)
                if args.negatives:
                    for key, (route, expected) in NEGATIVES.items():
                        try:
                            probe(context, url, functions, 390, route, mutation=key)
                        except ContractError as error:
                            require(error.code == expected, "NEGATIVE_WRONG_ASSERTION", (key, expected, error.code))
                            negative_results.append({"id": key, "status": "PASS", "rejectedBy": error.code,
                                                     "witness": error.witness})
                        else:
                            raise ContractError("NEGATIVE_NOT_REJECTED", key)
            return {"status": "RED_REPRODUCED" if args.baseline else "PASS", "chromium": browser.version,
                    "testScope": "Actual shipped HTML and CSS. Exact extracted Students functions in real DOM. "
                                 "Debt visibility and SDK are synthetic. App scripts are isolated by CSP.",
                    "htmlSHA256": sha((args.root / "index.html").read_bytes()),
                    "studentsSHA256": sha((args.root / "js/modules/students.js").read_bytes()),
                    "sourceFunctionSHA256": {key: sha(value.encode()) for key, value in functions.items()},
                    "viewports": rows, "noOpCases": no_ops, "negativeControls": negative_results}
    finally:
        server.shutdown()
        server.server_close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--baseline", action="store_true")
    parser.add_argument("--negatives", action="store_true")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    assert not (args.baseline and args.negatives)
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    result = run(args)
    args.output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print(f"{result['status']} actual browser accessible names {len(result['viewports'])}/6, "
          f"negative controls {len(result['negativeControls'])}")


if __name__ == "__main__":
    main()
