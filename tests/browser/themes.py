"""node tests/browser/ux-run.mjs --themes. Data sintetis dan trafik loopback saja."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["PLATFORM_ORIGIN"]
assert urlparse(base).hostname == "127.0.0.1"
evidence = os.environ.get("EVIDENCE_DIR")
errors = []
expect.set_options(timeout=5000)


def device(width, height, mode="light", session="PLATFORM_SESSION"):
    ctx = browser.new_context(viewport={"width": width, "height": height},
                              reduced_motion="reduce", color_scheme="light")
    ctx.add_cookies([{"name": "fimo_session", "value": os.environ[session], "url": base},
                     {"name": "oms-theme", "value": mode, "url": base}])
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
    page = ctx.new_page()
    page.set_default_timeout(7000)
    page.on("pageerror", lambda e: errors.append((page.url, str(e)[:150])))
    page.on("response", lambda r: errors.append((r.url, r.status)) if r.status >= 500 else None)
    return page


def capture(page, name):
    if evidence:
        page.screenshot(path=str(Path(evidence) / (name + ".png")), animations="disabled")


def visit(page, route):
    response = page.goto(base + route)
    assert response.ok and urlparse(page.url).path == urlparse(route).path, (route, response.status)
    expect(page.locator("#main-content")).to_be_visible()
    page.evaluate("document.fonts.ready")
    expect(page.locator(".request-feedback[open],nextjs-portal")).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (page.viewport_size, route)
    assert not errors, errors


def panel(page, menu=False):
    if menu:
        if page.viewport_size["width"] <= 860:
            page.locator(".nav-toggle").click()
        sidebar = page.locator("#staff-sidebar")
        if sidebar.locator("#links-settings[inert], details:not([open]):has(.appearance-trigger)").count():
            sidebar.get_by_text("Pengaturan", exact=True).click()
        sidebar.locator(".appearance-trigger").click()
    else:
        page.locator(".account-btn").click()
        page.get_by_role("menuitem", name="Tampilan", exact=True).click()
    dialog = page.get_by_role("dialog", name="Tampilan FIMO")
    expect(dialog).to_be_visible()
    return dialog


def select(dialog, name):
    radio = dialog.get_by_role("radio", name=name, exact=True)
    radio.locator("..").click()
    expect(radio).to_be_checked()


def save(dialog):
    dialog.get_by_role("button", name="Simpan", exact=True).click()
    expect(dialog).to_have_count(0)


def check_style(page, style):
    expect(page.locator(".aurora-mist")).to_have_attribute("data-style", style)
    expect(page.locator(".classic-nav" if style == "classic" else ".fleet-tabs")).to_have_count(1)
    assert ("Urbanist" in page.locator("body").evaluate("b=>getComputedStyle(b).fontFamily")) == (style == "ux2")


def check_navigation(page, classic):
    sidebar = page.locator("#staff-sidebar")
    tip = page.locator(".nav-hint")
    mode = "classic" if classic else "ux2"
    mobile = page.locator(".nav-toggle")
    toggle = sidebar.locator(".rail-toggle")
    if classic:
        expect(toggle).to_have_accessible_name("Ringkas menu")
        expect(sidebar.locator(".brand-logo")).to_have_css("height", "64px")
        expect(page.locator(".app-header")).to_have_css("height", "64px")
        expect(sidebar).to_have_css("transition-duration", "0s")
        links = sidebar.locator(".classic-nav :is(a,summary,button):visible")
        def positions():
            return links.evaluate_all("""items=>items.map(el=>{
                const {x,width,y}=el.querySelector('svg').getBoundingClientRect()
                return [x+width/2,y,el.offsetHeight]
            })""")
        expanded = positions()
        assert len(expanded) >= 10 and all(x == 32 and h == 40 for x, y, h in expanded), expanded
        capture(page, "navigation/classic-open")
        toggle.click()
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(sidebar).to_have_css("width", "64px")
        assert positions() == expanded
        print("PASS NAV classic toggle, alignment and reduced motion", flush=True)

        page.keyboard.press("Tab")
        expect(tip).to_have_text("Beranda")
        page.keyboard.press("Escape")
        expect(tip).to_have_count(0)
        sidebar.locator('a[href="/branding/bookings"]').hover()
        expect(tip).to_have_text("Branding TransJogja · Branding")
        expect(tip).to_be_in_viewport()
        capture(page, "navigation/classic-compact")
        page.reload()
        expect(sidebar).to_have_css("width", "64px")
        expect(toggle).to_have_accessible_name("Perluas menu")
        print("PASS NAV classic hints, Escape and device persistence", flush=True)
    else:
        expect(toggle).to_have_count(0)
        dock = sidebar.locator(".fleet-dock")
        dock.get_by_role("link", name="Application Hub").hover()
        expect(tip).to_have_text("Application Hub")
        capture(page, "navigation/ux2-dock")
        page.mouse.move(0, 0)
        expect(tip).to_have_count(0)
        page.set_viewport_size({"width": 960, "height": 360})
        dock.get_by_role("link", name="Work Drive").hover()
        expect(tip).to_be_in_viewport()
        print("PASS NAV dock labels and short desktop", flush=True)
        for width in [861, 900, 1024, 1280]:
            page.set_viewport_size({"width": width, "height": 740})
            for button in sidebar.locator(".fleet-tabs .nav-group-toggle").all():
                button.click()
                panel = sidebar.locator(".nav-submenu.is-open")
                expect(panel).to_be_visible()
                assert panel.evaluate("""el=>{const r=el.getBoundingClientRect()
                    return r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 }"""), (width, button.inner_text())
                page.keyboard.press("Escape")
                expect(button).to_be_focused()
        print("PASS NAV wrapped menus at four laptop widths", flush=True)

    for width in [320, 390, 768]:
        page.set_viewport_size({"width": width, "height": 568 if width == 320 else 844})
        mobile.click()
        expect(toggle).to_be_hidden()
        expect(sidebar).to_be_visible()
        expect(sidebar.locator('a[href="/home"]').first).to_be_focused()
        close = page.locator(".nav-close")
        expect(close).to_have_css("width", "44px")
        page.keyboard.press("Shift+Tab")
        expect(close).to_be_focused()
        page.keyboard.press("Tab")
        if not classic:
            sidebar.get_by_role("button", name="Branding TransJogja").click()
        expect(sidebar.locator('a[href="/branding/bookings"]')).to_be_visible()
        assert sidebar.locator("a:visible,summary:visible,button:visible").evaluate_all("""items=>
            items.filter(el=>!el.closest('[inert]')).every(el=>el.offsetHeight>=44)""")
        assert sidebar.evaluate("el=>el.scrollWidth<=el.clientWidth")
        if width == 390:
            capture(page, "navigation/" + mode + "-mobile")
        if sidebar.locator("#links-settings[inert], details:not([open]):has(.appearance-trigger)").count():
            sidebar.get_by_text("Pengaturan", exact=True).click()
        sidebar.locator(".appearance-trigger").click()
        expect(page.get_by_role("dialog", name="Tampilan FIMO")).to_be_visible()
        page.keyboard.press("Escape")
        expect(mobile).to_be_focused()
    page.set_viewport_size({"width": 1440, "height": 900})
    if classic:
        expect(sidebar).to_have_css("width", "64px")
        toggle.click()
        expect(sidebar).to_have_css("width", "270px")
        draft = page.locator('input[name="lambung"]')
        draft.fill("9988")
        page.emulate_media(reduced_motion="no-preference")
        # Ukur animasi CSS pada waktu yang sama meski mesin tes sedang sibuk.
        widths = sidebar.evaluate("""el => {
            const width = () => el.getBoundingClientRect().width
            const start = width()
            el.querySelector('button.rail-toggle').click()
            return new Promise(resolve => requestAnimationFrame(() => {
                const end = width()
                const anim = el.getAnimations().find(a => a.transitionProperty === 'width')
                if (!anim) return resolve([start,end,end])
                anim.pause()
                anim.currentTime = 16
                const first = width()
                anim.finish()
                resolve([start,first,width()])
            }))
        }""")
        start, first, end = widths
        assert start == 270 and end == 64 and (start-first)/(start-end) >= .20, widths
        expect(draft).to_have_value("9988")
        toggle.click()
        expect(sidebar).to_have_css("width", "270px")
        expect(draft).to_have_value("9988")
        draft.fill("")
        page.emulate_media(reduced_motion="reduce")
        print("PASS NAV animation and filter draft", flush=True)
    print(f"PASS NAV {mode} mobile 320, 390, 768, focus and resize", flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = device(1440, 900, "dark")
    visit(page, "/workspace/applications")
    check_style(page, "ux2")
    dialog = panel(page, menu=True)
    capture(page, "settings-desktop-dark")
    select(dialog, "Klasik")
    select(dialog, "Polos")
    select(dialog, "Terang")
    check_style(page, "classic")
    expect(page.locator(".aurora-mist")).to_be_hidden()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    capture(page, "settings-desktop-light")
    dialog.get_by_text("Batal").click()
    check_style(page, "ux2")
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    expect(page.locator(".aurora-mist")).to_be_visible()
    print("PASS preview and cancel", flush=True)

    visit(page, "/branding/documents")
    field = page.locator("#n_perihal")
    field.fill("Draf Uji")
    upload = page.locator('form:has(button:text("Unggah foto")) input[type=file]')
    upload.set_input_files({"name": "contoh.png", "mimeType": "image/png", "buffer": b"contoh"})
    dialog = panel(page)
    select(dialog, "Klasik")
    select(dialog, "Polos")
    select(dialog, "Ikuti sistem")
    save(dialog)
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    page.emulate_media(color_scheme="dark")
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    expect(field).to_have_value("Draf Uji")
    assert upload.evaluate("el=>el.files[0].name") == "contoh.png"
    page.reload()
    check_style(page, "classic")
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    expect(page.locator(".aurora-mist")).to_be_hidden()
    print("PASS save, draft, upload, device mode and reload", flush=True)
    page.context.close()

    page = device(390, 844, "light", "UX_SECOND")
    visit(page, "/branding/bookings")
    check_style(page, "classic")
    expect(page.locator(".aurora-mist")).to_be_hidden()
    expect(page.locator(".branding-transaction-table")).to_be_visible()
    dialog = panel(page, menu=True)
    capture(page, "settings-mobile-light")
    dialog.get_by_text("Kembalikan default").click()
    select(dialog, "Gelap")
    capture(page, "settings-mobile-dark")
    save(dialog)
    expect(page.locator(".campaign-card").first).to_be_visible()
    print("PASS second session, mobile settings, reset and branding", flush=True)
    page.context.close()

    page = device(1280, 800, session="UX_LIMITED")
    visit(page, "/home")
    check_style(page, "ux2")
    expect(page.locator('aside a[href="/admin/users"]')).to_have_count(0)
    dialog = panel(page, menu=True)
    select(dialog, "Klasik")
    save(dialog)
    expect(page.locator('aside a[href="/admin/users"]')).to_have_count(0)
    page.locator(".rail-toggle").click()
    expect(page.locator('aside a[href="/admin/users"],aside a[href="/claim"]')).to_have_count(0)
    expect(page.locator('aside a[href="/branding/documents"]')).to_have_count(1)
    print("PASS nonadmin preferences", flush=True)
    page.context.close()
    assert not errors, errors
    page = device(1440, 900)
    visit(page, "/branding/buses")
    expect(page.locator("#bus_type")).to_be_hidden()
    page.locator(".bus-extra summary").click()
    page.locator("#bus_type").fill("Uji armada sintetis")
    dialog = panel(page)
    select(dialog, "Klasik")
    expect(page.locator(".bus-extra summary")).to_be_hidden()
    expect(page.locator("#bus_type")).to_be_visible()
    cols = page.locator("form:has(.bus-create) input:not([type=hidden])")
    expect(cols).to_have_count(5)
    assert cols.evaluate_all("els=>new Set(els.map(e=>e.getBoundingClientRect().left)).size") == 5
    page.keyboard.press("Escape")
    expect(page.locator("#bus_type")).to_be_visible()
    expect(page.locator("#bus_type")).to_have_value("Uji armada sintetis")
    print("PASS bus fields and cancel by keyboard", flush=True)

    for status in [401, 403, 428]:
        # Isolasi perilaku antarmuka. Penolakan HTTP nyata diuji di suite API dan popup.
        url = "**/api/preferences/appearance"
        page.route(url, lambda r: r.fulfill(status=status, json={"message": "Uji penolakan"}))
        dialog = panel(page)
        select(dialog, "Klasik")
        dialog.get_by_text("Simpan", exact=True).click()
        popup = page.locator(".request-feedback[open]")
        expect(popup).to_be_visible()
        popup.get_by_text("Tutup", exact=True).click()
        expect(dialog.get_by_role("radio", name="Klasik")).to_be_checked()
        dialog.get_by_text("Batal").click()
        check_style(page, "ux2")
        expect(page.locator("#bus_type")).to_have_value("Uji armada sintetis")
        page.unroute(url)
        print(f"PASS simulated appearance rejection {status}", flush=True)

    dialog = panel(page)
    select(dialog, "Klasik")
    save(dialog)
    reports = page.locator(".classic-group .classic-group")
    reports.locator("summary").click()
    expect(reports.locator("a")).to_have_count(3)
    reports.locator('a[href="/branding/pendapatan"]').click()
    page.wait_for_url(base + "/branding/pendapatan")
    check_style(page, "classic")
    expect(page.locator(".classic-group .classic-group a[aria-current=page]")).to_be_visible()
    print("PASS classic reports and client navigation", flush=True)

    visit(page, "/branding/bookings")
    check_navigation(page, classic=True)
    expect(page.locator('input[name="lambung"]')).to_be_visible()
    table = page.locator(".branding-transaction-table")
    table.locator(".row-clickable button[aria-expanded]").first.click()
    table.get_by_text("Edit lengkap").first.click()
    draft = table.locator('input[name="notes"]').first
    draft.fill("Catatan uji")
    dialog = panel(page)
    select(dialog, "UX 2")
    expect(table).to_be_hidden()
    expect(page.locator(".campaign-card").first).to_be_visible()
    save(dialog)
    dialog = panel(page)
    select(dialog, "Klasik")
    expect(draft).to_have_value("Catatan uji")
    expect(draft).to_be_visible()
    dialog.get_by_text("Batal").click()
    page.context.close()
    print("PASS branding editor survives view changes", flush=True)
    page = device(1440, 900, "dark")
    visit(page, "/branding/bookings")
    check_navigation(page, classic=False)
    page.context.close()

    page = device(320, 568)
    visit(page, "/home")
    dialog = panel(page, menu=True)
    select(dialog, "Polos")
    expect(dialog.get_by_text("Simpan", exact=True)).to_be_in_viewport()
    assert dialog.evaluate("el=>el.scrollWidth<=el.clientWidth")
    page.keyboard.press("Escape")
    expect(page.locator(".nav-toggle")).to_be_focused()
    page.context.close()
    print("PASS compact sheet, keyboard and focus", flush=True)
    assert not errors, errors

    routes = [
        "/", "/branding/bookings", "/claim", "/spm", "/operasional/bus?periode=2025-06",
        "/operasional/transaksi?periode=2025-06", "/home", "/branding/buses", "/branding/documents",
        "/claim/verify", "/claim/list", "/workspace/applications", "/agent", "/photo-stamp",
    ]
    for style in ["classic", "ux2"]:
        page = device(1280, 840)
        visit(page, "/home")
        dialog = panel(page)
        select(dialog, "Klasik" if style == "classic" else "UX 2")
        select(dialog, "Aurora Mist")
        save(dialog)
        page.context.close()
        for width, height in [(1440, 900), (390, 844)]:
            for mode in ["light", "dark"]:
                page = device(width, height, mode, "UX_SECOND")
                for route in routes:
                    visit(page, route)
                    check_style(page, style)
                    expect(page.locator("html")).to_have_attribute("data-theme", mode)
                    if route == "/branding/bookings":
                        target = ".branding-transaction-table" if style == "classic" else ".campaign-card"
                        expect(page.locator(target).first).to_be_visible()
                    if route == "/photo-stamp":
                        frame = page.frame_locator(".stamp-frame")
                        expect(frame.locator("#dropzone")).to_be_visible()
                        expect(frame.locator("html")).to_have_attribute("data-theme", mode)
                    if route == "/spm":
                        expect(page.locator(".spm-kpis")).to_be_visible()
                    if route.startswith("/operasional/"):
                        expect(page.locator("circle title").first).to_have_text(
                            "Jan · 52" if "/bus" in route else "Jun · 8.234")
                    name = urlparse(route).path.strip("/").replace("/", "-") or "dashboard"
                    capture(page, f"{style}-{width}-{mode}-{name}")
                    assert not errors, errors
                print(f"PASS {style} {width}px {mode} {len(routes)} routes", flush=True)
                page.context.close()
    browser.close()
