"""Matriks rute FIMO. Jalankan melalui node tests/browser/ux-run.mjs."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

origin = os.environ["PLATFORM_ORIGIN"]
assert urlparse(origin).hostname == "127.0.0.1"
routes = [
    "/branding/bookings", "/branding/buses", "/branding", "/branding/kanban", "/branding/documents",
    "/branding/pricing", "/branding/history", "/branding/pendapatan", "/branding/pendapatan/klaim",
    "/branding/rekap-bus", "/branding/surat-berakhir?ref=SYN-001", "/claim", "/claim/list", "/claim/master",
    "/claim/kanban", "/claim/new", "/claim/reports", "/claim/verify", "/claim/" + os.environ["UX_CLAIM"],
    "/spm", "/spm/reconciliation", "/spm/penalties", "/spm/rates", "/home", "/", "/search?q=SYN",
    "/operasional/bus?periode=2025-06", "/operasional/transaksi?periode=2025-06",
    "/notifications", "/agent", "/photo-stamp", "/workspace/applications", "/workspace/drive",
    "/admin/modules", "/admin/users", "/admin/users/" + os.environ["UX_USER"], "/change-password",
    "/branding/alokasi", "/login",
]
evidence = os.environ.get("EVIDENCE_DIR")
issues = []


def capture(name):
    if evidence:
        page.screenshot(path=str(Path(evidence) / f"{width}-{name}.png"), animations="disabled", timeout=12000)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    for width, height, theme in [
        (320, 780, "light"), (768, 1024, "dark"), (1440, 900, "light"),
        (360, 800, "dark"), (900, 1024, "light"), (1280, 840, "dark"),
    ]:
        context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
        context.add_cookies([{"name": "fimo_session", "value": os.environ["PLATFORM_SESSION"], "url": origin},
                             {"name": "oms-theme", "value": theme, "url": origin}])
        page = context.new_page()
        page.set_default_timeout(9000)
        # Batasi lalu lintas HTTP ke server pengujian lokal.
        page.route("**/*", lambda request: request.continue_()
                   if request.request.url.startswith(origin + "/") else request.abort())
        page.on("pageerror", lambda error: issues.append((width, route, str(error)[:160])))
        for route in routes:
            if route == "/login":
                context.clear_cookies(name="fimo_session")
            response = page.goto(origin + route, wait_until="load")
            target = "/branding/pendapatan" if route == "/branding/alokasi" else urlparse(route).path
            if not response.ok or urlparse(page.url).path != target:
                issues.append((width, route, response.status, urlparse(page.url).path))
            expect(page.locator("body")).to_be_visible()
            if route not in ("/login", "/change-password"):
                expect(page.locator("#main-content")).to_be_visible()
            expect(page.locator("html")).to_have_attribute("data-theme", theme)
            mist = page.locator(".aurora-mist")
            expect(mist).to_have_css("pointer-events", "none")
            expect(mist).to_have_css("animation-name", "none")
            if target.startswith("/operasional/"):
                bus = target.endswith("/bus")
                expect(page.locator("h1")).to_have_text("Operasional Bus" if bus else "Transaksi & Penumpang")
                expect(page.locator("main")).to_contain_text("Uji 1A" if bus else "Kartu Uji")
                expect(page.locator("circle title").first).to_have_text("Jan · 52" if bus else "Jun · 8.234")
            page.evaluate("document.fonts.ready")
            if route == "/photo-stamp":
                expect(page.frame_locator(".stamp-frame").locator("#dropzone")).to_be_visible()
            if route == "/spm":
                expect(page.locator(".spm-kpis")).to_be_visible()
            if page.locator(".request-feedback[open],nextjs-portal").count():
                issues.append((width, route, "dialog/error"))
            size = page.evaluate("document.documentElement.scrollWidth")
            if size > width:
                issues.append((width, route, "overflow", size))
            shot = target.replace(os.environ["UX_USER"], "detail").replace(os.environ["UX_CLAIM"], "detail")
            capture(shot.strip("/").replace("/", "-") or "dashboard")
            if route == "/photo-stamp":
                stamp = page.frame_locator(".stamp-frame")
                expect(stamp.locator("html")).to_have_attribute("data-theme", theme)
                stamp.get_by_role("button", name="Satuan", exact=True).click()
                expect(stamp.get_by_role("button", name="Satuan", exact=True)).to_have_attribute("aria-pressed", "true")
                assert stamp.locator("html").evaluate("el => el.scrollWidth <= el.clientWidth")
            if route == "/home":
                page.locator(".account-btn").click()
                page.keyboard.press("ArrowDown")
                expect(page.get_by_role("menuitem").first).to_be_focused()
                page.keyboard.press("Escape")
                expect(page.locator(".account-btn")).to_be_focused()
                page.locator(".notification-bell").click()
                expect(page.locator(".notification-popover")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.locator(".notification-bell")).to_be_focused()
                expect(page.locator(".notification-popover")).to_have_count(0)
                if width <= 860:
                    agent = page.locator(".agent-fab")
                    bounds = agent.bounding_box()
                    dock = page.locator(".bottom-nav").bounding_box()
                    assert bounds["x"] >= dock["x"] + dock["width"]
                    page.mouse.move(bounds["x"] + 25, bounds["y"] + 25)
                    page.mouse.down()
                    page.mouse.move(width - 50, height - 200, steps=6)
                    page.mouse.up()
                    expect(agent).to_have_attribute("data-docked", "false")
                    page.mouse.move(width - 50, height - 200)
                    page.mouse.down()
                    page.mouse.move(width - 44, height - 34, steps=6)
                    page.mouse.up()
                    expect(agent).to_have_attribute("data-docked", "true")
                    page.locator(".nav-toggle").click()
                    page.keyboard.press("Shift+Tab")
                    expect(page.locator(".nav-close")).to_be_focused()
                    page.keyboard.press("Escape")
                    expect(page.locator(".nav-toggle")).to_be_focused()
                else:
                    button = page.locator(".fleet-tabs").get_by_role("button", name="Branding TransJogja")
                    button.click()
                    expect(page.locator("#links-branding")).to_be_visible()
                    page.keyboard.press("Escape")
                    expect(button).to_be_focused()
            if route == "/branding/pricing":
                page.get_by_role("link", name="Tarif App", exact=True).click()
                expect(page.get_by_role("link", name="Tarif App", exact=True)).to_have_attribute("aria-current", "page")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if route == "/branding/documents":
                page.locator("#n_perihal").fill("Draf sintetis")
                page.locator(".jump-links a[href='#foto']").click()
                expect(page.locator("#foto")).to_be_in_viewport()
                expect(page.locator("#n_perihal")).to_have_value("Draf sintetis")
            if route.startswith("/admin/users/"):
                permission = page.locator('[name="permission_branding.bus.view"]')
                original = permission.is_checked()
                permission.locator("..").click()
                page.get_by_label("Cari modul atau kode izin").fill("claim")
                expect(permission).to_be_hidden()
                assert permission.evaluate("e => new FormData(e.form).has(e.name)") != original
                page.get_by_role("button", name="Reset pencarian").click()
                assert permission.is_checked() != original
            if route == "/workspace/applications":
                page.emulate_media(reduced_motion="no-preference")
                expect(mist).to_have_css("animation-name", "none" if width <= 860 else "mist-breathe")
                page.emulate_media(reduced_motion="reduce", forced_colors="active")
                expect(mist).to_be_hidden()
                page.emulate_media(forced_colors="none")
                expect(mist).to_be_visible()
            if route.startswith("/workspace/"):
                search = page.locator(".workspace-search input")
                search.fill("tidak-ada-ux-sintetis")
                expect(page.locator(".workspace-empty")).to_be_visible()
                page.get_by_role("button", name="Reset filter").click()
                expect(page.locator(".workspace-card").first).to_be_visible()
            if route == "/agent":
                page.locator('main a[href*="scope=agent_branding_fleet"]').click()
                result = page.get_by_role("region", name="Hasil Agent")
                expect(result).to_contain_text("SYN 00 UX")
                capture("agent-fleet")
            if route == "/branding/buses":
                page.locator(".dt-check-all").check()
                expect(page.locator(".dt-row-check:checked")).to_have_count(13)
                page.get_by_role("button", name="Bersihkan").click()
                expect(page.locator(".dt-row-check:checked")).to_have_count(0)
                page.get_by_role("button", name="Kolom", exact=True).click()
                expect(page.get_by_role("group", name="Visibilitas kolom")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.get_by_role("button", name="Kolom", exact=True)).to_be_focused()
                page.locator("summary").filter(has_text="Edit / Hapus").first.click()
                expect(page.get_by_label("Nomor armada", exact=True).first).to_be_visible()
                page.get_by_role("button", name="Hapus bus").first.click()
                expect(page.get_by_role("alertdialog")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.get_by_role("button", name="Hapus bus").first).to_be_focused()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if route == "/branding/bookings":
                expect(page.locator(".campaign-card")).to_have_count(7)
                initial = page.locator(".campaign-card").first.bounding_box()
                assert initial["y"] < height - 112, initial
                page.locator(".campaign-card").first.click()
                panel = page.get_by_role("dialog", name="Detail branding")
                expect(panel).to_be_visible()
                assert panel.evaluate("el => el.scrollWidth <= el.clientWidth")
                capture("detail")
                page.keyboard.press("Escape")
                expect(page.locator(".campaign-card").first).to_be_focused()
                page.locator(".campaign-card").first.click()
                panel.get_by_text("Buka transaksi di tabel").click()
                expect(page.locator(".branding-reference-member").first).to_be_visible()
                page.get_by_role("button", name="Kartu", exact=True).click()
                page.get_by_label("Urutkan transaksi").select_option("brand")
                expect(page.locator(".campaign-title").first).to_have_text("Layar Kota")
                page.get_by_role("button", name="Urutkan menurun").click()
                expect(page.locator(".campaign-title").first).to_have_text("Sora Kopi")
                page.keyboard.press("Control+k")
                search = page.get_by_role("textbox", name="Pencarian global")
                expect(search).to_be_focused()
                search.fill("SYN")
                expect(page.locator(".gs-hit").first).to_be_visible()
                page.keyboard.press("ArrowDown")
                expect(page.locator(".gs-hit").first).to_be_focused()
                page.keyboard.press("Escape")
                expect(search).to_be_focused()
                page.get_by_role("button", name="Tambah branding", exact=True).click()
                create = page.get_by_role("dialog", name="Tambah branding")
                expect(create).to_be_visible()
                for tab in ["Indoor", "App", "Outdoor"]:
                    create.get_by_role("button", name=tab, exact=True).click()
                    assert create.evaluate("el => el.clientWidth >= el.scrollWidth"), (width, tab)
                capture("booking-form")
                page.keyboard.press("Escape")
                expect(create).to_be_hidden()
        print(f"{width}px {theme} · {len(routes)} routes · {len(issues)} cumulative issues", flush=True)
        context.close()
    browser.close()
assert not issues, issues
