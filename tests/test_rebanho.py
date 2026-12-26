import subprocess, time, json, sys, os, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB, API = 8950, 8951
procs = [subprocess.Popen([sys.executable, "-m", "http.server", str(WEB), "--bind", "127.0.0.1"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
         subprocess.Popen([sys.executable, os.path.join(ROOT, "tests/mock_supabase.py"), str(API)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
time.sleep(1.2)
URL = f"http://127.0.0.1:{WEB}/index.html"
errs, falhas = [], []
def ok(c, m):
    print(("OK   " if c else "FALHA ") + m)
    if not c: falhas.append(m)
def api(p): return json.load(urllib.request.urlopen(f"http://127.0.0.1:{API}{p}"))
def abrir(ctx):
    pg = ctx.new_page(); pg.set_default_timeout(6000); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda d: d.accept()); pg.goto(URL); pg.wait_for_selector("#app *"); return pg
def cfg(ctx): ctx.route("**/js/config.js", lambda r: r.fulfill(content_type="application/javascript", body='window.AGRO_CONFIG={url:"http://127.0.0.1:%d",anon:"anon-key"};' % API))
def txt(pg): return pg.inner_text("#app")
def novo(pg, brinco, sexo="M", cat="Boi", pasto="Pasto A", peso=""):
    pg.click("[data-novoanimal]"); pg.fill("#a-brinco", brinco); pg.select_option("#a-sexo", sexo); pg.select_option("#a-cat", cat); pg.fill("#a-pasto", pasto)
    if peso and pg.query_selector("#a-peso"): pg.fill("#a-peso", peso)
    pg.click("[data-salvaranimal]")
def reg(pg, tipo, brinco=None, **k):
    pg.click("#abas [data-tab=registrar]"); pg.select_option("#e-tipo", tipo)
    if brinco: pg.fill("#e-brinco", brinco)
    for f, v in k.items(): pg.fill("#e-" + f, v)
    pg.click("[data-salvarev]")
def sync_ok(pg): pg.wait_for_function("document.querySelector('#sync').textContent==='Sincronizado'", timeout=8000)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}); pg = abrir(ctx)
    ok("Cadastre o primeiro animal" in txt(pg) and pg.is_hidden("#sync"), "local: tela vazia e sem chip")
    pg.click("[data-novoanimal]"); pg.click("[data-salvaranimal]"); ok("brinco" in pg.inner_text("#erro"), "animal sem brinco é barrado")
    pg.fill("#a-brinco", "101"); pg.click("[data-salvaranimal]"); ok("sexo" in pg.inner_text("#erro"), "animal sem sexo é barrado")
    pg.select_option("#a-sexo", "M"); pg.fill("#a-pasto", "Pasto A"); pg.click("[data-salvaranimal]"); ok("101" in txt(pg), "animal salvo")
    novo(pg, "104", pasto="Pasto A", peso="250"); ok("250 kg" in txt(pg), "peso de entrada vira a primeira pesagem")
    pg.click("[data-novoanimal]"); pg.fill("#a-brinco", "101"); pg.select_option("#a-sexo", "F"); pg.click("[data-salvaranimal]"); ok("Já existe" in pg.inner_text("#erro"), "brinco repetido é barrado"); pg.click("[data-cancelar]")
    novo(pg, '<img src=x onerror="window.__xss=1">', pasto="Pasto B"); ok(pg.evaluate("window.__xss") is None and "<img" in txt(pg), "XSS escapado no brinco")
    # pesagem e GMD
    pg.fill("#busca", "101"); pg.click("[data-pesar]"); pg.fill("#e-data", "2026-11-01"); pg.fill("#e-peso", "330"); pg.click("[data-salvarev]")
    ok("330 kg" in txt(pg), "pesagem pelo botão Pesar")
    reg(pg, "pesagem", "101", peso="355,5", data="2026-12-01"); pg.click("#abas [data-tab=rebanho]"); pg.fill("#busca", "101"); pg.click("[data-animal]")
    t = txt(pg); ok("355,5 kg" in t and "0,85 kg" in t, "GMD = (355,5 − 330) ÷ 30 dias = 0,85 kg/dia")
    ok("+25,5 kg" in t, "ganho desde a 1ª pesagem (+25,5 kg)")
    # carência bloqueia venda
    pg.click("[data-ev=tratamento]"); pg.fill("#e-produto", "Ivermectina"); pg.fill("#e-carencia", "28"); pg.fill("#e-data", "2026-12-20"); pg.click("[data-salvarev]")
    ok("Em carência até 17/01/2027" in txt(pg), "tratamento com 28 dias de carência mostra a data de liberação")
    pg.click("[data-ev=venda]"); pg.fill("#e-destino", "Frigorífico"); pg.fill("#e-valor", "5000"); pg.click("[data-salvarev]"); ok("Em carência" in pg.inner_text("#erro"), "venda dentro da carência é barrada")
    pg.click("[data-cancelar]")
    # futuro
    pg.click("[data-ev=vacina]"); pg.fill("#e-produto", "Aftosa"); pg.fill("#e-data", "2030-01-01"); pg.click("[data-salvarev]"); ok("futuro" in pg.inner_text("#erro"), "data no futuro é barrada")
    pg.fill("#e-data", "2026-12-20"); pg.fill("#e-proximo", "2026-12-10"); pg.click("[data-salvarev]"); ok("depois da aplicação" in pg.inner_text("#erro"), "reforço antes da aplicação é barrado")
    pg.fill("#e-proximo", "2027-01-05"); pg.click("[data-salvarev]"); ok("Reforço de" in txt(pg) and "05/01/2027" in txt(pg), "vacina com reforço marcado")
    # lote
    pg.click("[data-voltar]"); novo(pg, "102", pasto="Pasto A"); novo(pg, "103", pasto="Pasto A")
    pg.click("#abas [data-tab=registrar]"); pg.select_option("#e-tipo", "vacina"); pg.select_option("#e-alvo", "lote"); pg.select_option("#e-pasto", "Pasto A"); pg.fill("#e-produto", "Brucelose"); pg.fill("#e-data", "2026-12-22"); pg.click("[data-salvarev]")
    ok("4 animais" in pg.inner_text("#toast"), "vacina em lote: 4 animais do Pasto A")
    pg.select_option("#e-tipo", "movimentacao"); pg.select_option("#e-alvo", "lote"); pg.select_option("#e-pasto", "Pasto A"); pg.fill("#e-destino", "Pasto C"); pg.click("[data-salvarev]")
    pg.click("#abas [data-tab=rebanho]"); ok("Pasto C" in txt(pg) and pg.locator("[data-pasto]").count() >= 2, "mudança de pasto em lote reorganiza os pastos")
    # venda / morte
    pg.fill("#busca", "102"); pg.click("[data-animal]"); pg.click("[data-ev=venda]"); pg.fill("#e-destino", "Fazenda Boa Vista"); pg.fill("#e-valor", "4800"); pg.click("[data-salvarev]")
    ok("Vendido" in txt(pg) and "R$ 4.800,00" in txt(pg), "venda registrada e animal sai do rebanho")
    pg.click("[data-voltar]"); ok("102" not in txt(pg), "vendido some da lista de ativos")
    pg.select_option("#fs", "vendido"); ok("102" in txt(pg), "filtro Situação mostra o vendido")
    reg(pg, "pesagem", "102", peso="500"); ok("já saiu do rebanho" in pg.inner_text("#erro"), "não registra evento de animal vendido")
    reg(pg, "pesagem", "999", peso="500"); ok("Não achei esse brinco" in pg.inner_text("#erro"), "brinco inexistente avisa")
    # alertas
    pg.click("#abas [data-tab=alertas]"); t = txt(pg); ok("Em carência" in t and "Reforço de vacina" in t, "alertas de carência e reforço")
    with pg.expect_download() as d: pg.click("#abas [data-tab=ajustes]"); pg.click("[data-csv=rebanho]")
    csv = open(d.value.path(), encoding="utf-8-sig").read(); ok(csv.startswith('"Brinco"') and "Pasto C" in csv, "CSV do rebanho")
    pg.reload(); pg.wait_for_selector("#app *"); ok("101" in txt(pg), "dados persistem")
    pg.click("#abas [data-tab=ajustes]"); pg.click("[data-limpar]"); pg.click("[data-demo]"); pg.click("#abas [data-tab=alertas]"); t = txt(pg)
    ok("Em carência" in t and "Reforço" in t, "exemplos geram alertas")
    ctx.close()

    api("/__reset")
    cd = b.new_context(viewport={"width": 390, "height": 844}); cfg(cd); d = abrir(cd)
    d.fill("#l-email", "dono@fazenda.com"); d.fill("#l-senha", "senha123"); d.click("[data-entrar]"); d.wait_for_selector("#abas:visible")
    novo(d, "501", pasto="Pasto A"); novo(d, "502", sexo="F", cat="Vaca", pasto="Pasto A"); reg(d, "pesagem", "501", peso="400"); sync_ok(d)
    dump = api("/__dump")["db"]; ok(len(dump["animais"]) == 2 and len(dump["eventos"]) == 1, "dono: animais e eventos no servidor")
    cc = b.new_context(viewport={"width": 390, "height": 844}); cfg(cc); c = abrir(cc)
    c.fill("#l-email", "campo@fazenda.com"); c.fill("#l-senha", "senha123"); c.click("[data-entrar]"); c.wait_for_selector("#abas:visible"); sync_ok(c)
    ok("501" in txt(c) and "400 kg" in txt(c), "campo: baixou animais e pesos")
    c.click("[data-animal] >> nth=0"); ok(c.query_selector("[data-ev=venda]") is None and c.query_selector("[data-edanimal]") is None and c.query_selector("[data-delanimal]") is None, "campo: sem venda, sem editar, sem excluir")
    c.click("[data-voltar]"); c.click("#abas [data-tab=registrar]"); ok("venda" not in c.inner_html("#e-tipo").lower(), "campo: tipo venda não aparece")
    cc.set_offline(True); reg(c, "pesagem", "501", peso="412", data="2026-12-24"); c.wait_for_timeout(1200)
    ok("a enviar" in c.inner_text("#sync") or "Sem internet" in c.inner_text("#sync"), "campo offline: pesagem na fila")
    novo_bez = lambda: (c.click("#abas [data-tab=rebanho]"), novo(c, "601", cat="Bezerro(a)", pasto="Pasto A"))
    novo_bez()
    cc.set_offline(False); c.click("#sync"); sync_ok(c)
    dump = api("/__dump")["db"]; ok(any(a["brinco"] == "601" for a in dump["animais"].values()) and any(e["peso_kg"] == 412 for e in dump["eventos"].values()), "volta o sinal: pesagem e bezerro novo enviados")
    d.click("#abas [data-tab=ajustes]"); d.click("[data-sync]"); sync_ok(d); d.click("#abas [data-tab=rebanho]"); ok("601" in txt(d), "dono recebeu o bezerro cadastrado pelo campo")
    # brinco duplicado entre aparelhos
    cc.set_offline(True); c.click("#abas [data-tab=rebanho]"); novo(c, "700", pasto="Pasto A"); cc.set_offline(False)
    novo(d, "700", pasto="Pasto B"); sync_ok(d); c.click("#sync"); sync_ok(c); d.click("#abas [data-tab=ajustes]"); d.click("[data-sync]"); sync_ok(d)
    d.click("#abas [data-tab=alertas]"); ok("Brinco repetido" in txt(d), "mesmo brinco criado em dois aparelhos: alerta de repetido")
    api("/__expire?email=campo@fazenda.com"); reg(c, "pesagem", "501", peso="420", data="2026-12-25"); c.click("#sync"); sync_ok(c)
    ok(any(e["peso_kg"] == 420 for e in api("/__dump")["db"]["eventos"].values()), "token expirado: renovou e enviou")
    c.evaluate("(()=>{var D=Rebanho.D();var id='bbbbbbbb-0000-0000-0000-000000000009';D.eventos.push({id:id,propriedade_id:D.sess.perfil.propriedade_id,animal_id:D.animais[0].id,tipo:'venda',data:'2026-12-01',peso_kg:0,produto:'',dose:'',carencia_dias:0,proximo:null,destino:'X',valor:100,responsavel:'',obs:'',deleted:false,updated_at:''});D.outbox.push({t:'eventos',id:id});Rebanho.salvar()})()")
    c.click("#sync"); c.wait_for_function("document.querySelector('#sync').textContent.indexOf('Erro')===0", timeout=8000)
    ok(not any(e["tipo"] == "venda" for e in api("/__dump")["db"]["eventos"].values()), "servidor nega venda feita por perfil campo")
    d.click("#abas [data-tab=ajustes]"); d.click("[data-sair]"); ok("Entrar" in txt(d), "sair volta ao login")
    d.click("[data-local]"); ok("Cadastre o primeiro animal" in txt(d), "modo local a partir do login")
    b.close()
for pr in procs: pr.terminate()
print("\nERROS JS:", errs); print("FALHAS:", falhas)
