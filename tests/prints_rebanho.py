import subprocess, sys, time, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8952", "--bind", "127.0.0.1"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = "http://127.0.0.1:8952/index.html"
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2); pg = ctx.new_page(); pg.set_default_timeout(6000)
    pg.goto(U); pg.click("[data-demo]"); pg.wait_for_selector(".item")
    def shot(n): pg.evaluate("document.getElementById('toast').hidden=true"); pg.mouse.move(0, 0); pg.wait_for_timeout(150); pg.screenshot(path=f"{ROOT}/prints/{n}.jpg", type="jpeg", quality=88)
    shot("1-rebanho")
    pg.fill("#busca", "104"); pg.click("[data-animal]"); shot("2-animal")
    pg.click("[data-voltar]"); pg.click("#abas [data-tab=registrar]"); pg.select_option("#e-tipo", "vacina"); pg.select_option("#e-alvo", "lote"); pg.fill("#e-produto", "Aftosa"); pg.fill("#e-carencia", "0"); shot("3-lote")
    pg.click("#abas [data-tab=alertas]"); shot("4-alertas")
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    ctx2.route("**/js/config.js", lambda r: r.fulfill(content_type="application/javascript", body='window.AGRO_CONFIG={url:"http://127.0.0.1:9",anon:"x"};'))
    g = ctx2.new_page(); g.goto(U); g.wait_for_selector(".login"); g.screenshot(path=f"{ROOT}/prints/5-login.jpg", type="jpeg", quality=88)
    b.close()
srv.terminate()
