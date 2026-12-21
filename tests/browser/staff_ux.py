"""Regression checks against the synthetic platform fixture in platform.test.mjs."""
import os
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

origin = os.environ["PLATFORM_ORIGIN"]
assert urlparse(origin).hostname == "127.0.0.1"


def visit(page, path):
    response = page.goto(origin + path, wait_until="networkidle")
    assert response.ok, (path, response.status)
    expect(page.locator("main").first).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), path


def check_spm_warning(page, selector):
    """Warning text needs 4.5:1 against its own opaque background, including on glass cards."""
    target = page.locator(selector).first
    expect(target).to_be_visible()
    colors = target.evaluate("""el => {
        const style = getComputedStyle(el);
        return [style.color, style.backgroundColor, ...Array.from(el.querySelectorAll('b,span,svg'), n => getComputedStyle(n).color)];
    }""")

    def luminance(rgb):
        assert rgb.startswith("rgb("), rgb
        channels = [int(n) / 255 for n in rgb[4:-1].split(",")]
        linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels]
        return sum(a * b for a, b in zip(linear, [0.2126, 0.7152, 0.0722]))

    background = luminance(colors[1])
    for color in [colors[0], *colors[2:]]:
        low, high = sorted([luminance(color), background])
        assert (high + 0.05) / (low + 0.05) >= 4.5, (selector, colors)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 320, "height": 740}, reduced_motion="reduce")
    context.add_cookies([{"url": origin, "name": "fimo_session", "value": os.environ["PLATFORM_SESSION"]}])
    page = context.new_page()
    visit(page, "/")
    page.locator('a[href="#kalender"]').click()
    expect(page.locator("#kalender")).to_be_in_viewport()
    branding = page.locator(".bottom-nav").get_by_role("button", name="Branding")
    branding.click()
    sheet = page.locator(".tab-sheet")
    for report in ("pendapatan", "pendapatan/klaim", "rekap-bus"):
        expect(sheet.locator(f'a[href="/branding/{report}"]')).to_be_visible()
    page.keyboard.press("Escape")
    expect(branding).to_be_focused()
    page.locator(".nav-toggle").click()
    expect(page.locator("#staff-sidebar")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".nav-toggle")).to_be_focused()

    search = page.get_by_role("textbox", name="Pencarian global")
    search.fill("SYN")
    expect(page.locator(".gs-hit").first).to_be_visible()
    bounds = page.locator(".gs-dropdown").bounding_box()
    assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= 320
    page.locator(".gs-hit").first.focus()
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    expect(page.locator(".gs-dropdown")).to_have_count(0)

    visit(page, "/branding/bookings?q=SYN")
    expect(page.locator('main a[href="/branding/bookings?baru=1"]')).to_have_count(0)
    page.get_by_role("button", name="Tambah branding", exact=True).click()
    modal = page.get_by_role("dialog", name="Tambah branding")
    expect(modal).to_be_visible()
    assert modal.evaluate("el => el.scrollWidth <= el.clientWidth")
    modal.get_by_label("Tanggal mulai").fill("2030-02-01")
    modal.get_by_label("Tanggal selesai").fill("2030-02-10")
    expect(modal.get_by_role("alert")).to_contain_text("26 hari")
    page.keyboard.press("Escape")
    expect(page).to_have_url(origin + "/branding/bookings?q=SYN")

    visit(page, "/branding/documents")
    page.locator("#n_deadline").fill("2030-02-28")
    page.locator("#n_skema").select_option("TIGA_TAHAP")
    expect(page.locator("#n_deadline")).to_be_hidden()
    page.locator("#n_t1").fill("Februari")
    form = page.locator("form:has(#n_skema)")
    assert form.evaluate("el => !new FormData(el).has('pay_deadline')")
    page.locator("#n_skema").select_option("SEKALI")
    expect(page.locator("#n_deadline")).to_have_value("2030-02-28")
    assert form.evaluate("el => !new FormData(el).has('termin_1')")

    visit(page, "/claim/new")
    expect(page.get_by_role("button", name="Buat Klaim")).to_be_disabled()
    visit(page, "/claim/master")
    visit(page, "/branding")
    visit(page, "/claim/reports")
    visit(page, "/spm")
    check_spm_warning(page, ".spm-demo .spm-banner")
    toggle = page.get_by_role("button", name="Ganti tema terang / gelap")
    toggle.click()
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    check_spm_warning(page, ".spm-demo .spm-banner")
    toggle.click()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    page.locator(".spm-filters input").fill("203")
    expect(page.locator(".spm-demo").get_by_role("alert")).to_contain_text("Masukkan tahun")
    expect(page.locator(".spm-kpis")).to_have_count(0)
    page.get_by_role("button", name="Reset filter").click()
    expect(page.locator(".spm-kpis")).to_be_visible()
    visit(page, "/spm/rates")
    check_spm_warning(page, ".spm-banner")
    check_spm_warning(page, ".rate-table .pill-warn")
    page.set_viewport_size({"width": 900, "height": 900})
    visit(page, "/spm/rates")
    visit(page, "/branding")
    visit(page, "/claim")
    visit(page, "/photo-stamp")
    stamp = page.frame_locator(".stamp-frame")
    stamp.get_by_role("button", name="Satuan", exact=True).click()
    page.get_by_role("button", name="Ganti tema terang / gelap").click()
    expect(stamp.locator("html")).to_have_attribute("data-theme", "dark")
    expect(stamp.get_by_role("button", name="Satuan", exact=True)).to_have_attribute("aria-pressed", "true")
    browser.close()
