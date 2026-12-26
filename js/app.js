(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = Rebanho.esc, rs = Rebanho.rs, fmt = Rebanho.fmt, app = $("#app");
  var S = { tab: "rebanho", aid: null, form: null, q: "", fPasto: "", fSit: "ativo", reg: { tipo: "pesagem", alvo: "animal", data: "", pasto: "" }, toastT: null, syncT: null, auth: "entrar" };
  var ICO = { "Bezerro(a)": "🐮", "Novilho(a)": "🐂", "Garrote": "🐂", "Boi": "🐂", "Vaca": "🐄", "Touro": "🐃", "Outro": "🐄" };
  var SIT = { ativo: "No rebanho", vendido: "Vendido", morto: "Morto" };

  function toast(m) { var t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(S.toastT); S.toastT = setTimeout(function () { t.hidden = true; }, 3500); }
  function marca(tab) { $$("#abas button").forEach(function (b) { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); }
  function ir(tab) { S.tab = tab; S.aid = S.form = null; marca(tab); pinta(); window.scrollTo(0, 0); }
  function precisaLogin() { return Rebanho.nuvemConfigurada() && !Rebanho.logado() && Rebanho.modo() !== "local"; }

  function pinta() {
    $("#negocio").textContent = Rebanho.D().cfg.nome || (Rebanho.logado() ? "" : "Neste aparelho");
    $("#abas").classList.toggle("sem", precisaLogin());
    var n = Rebanho.alertas().total, b = $("#abas [data-tab=alertas]"); b.textContent = n ? "Alertas (" + n + ")" : "Alertas";
    chip();
    if (precisaLogin()) return telaLogin();
    if (S.form) return S.form.k === "animal" ? formAnimal() : formEv();
    if (S.aid) return telaAnimal(Rebanho.animal(S.aid));
    ({ rebanho: telaRebanho, registrar: function () { S.form = { k: "ev", aba: true, animal: "" }; formEv(); S.form = null; }, alertas: telaAlertas, ajustes: telaAjustes })[S.tab]();
  }
  function chip() {
    var b = $("#sync"), e = Rebanho.estado;
    if (!Rebanho.logado()) { b.hidden = true; return; }
    var n = Rebanho.pendentes(), txt = e.sync === "sincronizando" ? "Sincronizando" : e.sync === "offline" ? "Sem internet" + (n ? " · " + n + " a enviar" : "") : e.sync === "erro" ? "Erro ao sincronizar" : n ? n + " a enviar" : "Sincronizado";
    b.hidden = false; b.className = "sync " + (e.sync || (n ? "offline" : "ok")); b.textContent = txt; b.title = e.msg || "";
  }
  Rebanho.onEstado = function () { chip(); if (!precisaLogin() && !S.form && S.tab !== "registrar" && !$("#app input:focus,#app select:focus,#app textarea:focus")) pinta(); };
  function agendaSync() { clearTimeout(S.syncT); if (Rebanho.logado()) S.syncT = setTimeout(function () { Rebanho.sincronizar(); }, 600); }

  /* ---------- login ---------- */
  function telaLogin() {
    var cria = S.auth === "criar";
    app.innerHTML = '<section class="bloco login"><h1>' + (cria ? "Criar conta da fazenda" : "Entrar") + '</h1><p class="sub">' + (cria ? "A primeira conta vira Dono e cria a propriedade. Funcionários são convidados depois." : "Use o e-mail e a senha que o dono cadastrou para você.") + '</p><p class="erro" id="erro" role="alert"></p>' +
      (cria ? '<label>Seu nome<input id="l-nome" autocomplete="name"></label>' : "") +
      '<label>E-mail<input id="l-email" type="email" autocomplete="username" inputmode="email"></label><label>Senha<input id="l-senha" type="password" autocomplete="' + (cria ? "new-password" : "current-password") + '"></label>' +
      '<button type="button" class="btn primary block" data-entrar>' + (cria ? "Criar conta" : "Entrar") + '</button><button type="button" class="btn leve block" data-troca>' + (cria ? "Já tenho conta" : "Primeira vez? Criar conta") + '</button><button type="button" class="btn leve block" data-local>Usar só neste aparelho</button><p class="dica">No modo "só neste aparelho" os dados não vão para a nuvem e não aparecem em outros celulares.</p></section>';
  }
  function fazLogin() {
    var em = $("#l-email").value.trim(), se = $("#l-senha").value, er = $("#erro"); er.textContent = "";
    if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = "Digite um e-mail válido."; return; } if (se.length < 6) { er.textContent = "A senha precisa de pelo menos 6 caracteres."; return; }
    var b = $("[data-entrar]"); b.disabled = true; b.textContent = "Aguarde...";
    var p = S.auth === "criar" ? Rebanho.criarConta(em, se, ($("#l-nome") || {}).value) : Rebanho.entrar(em, se);
    p.then(function () { S.tab = "rebanho"; pinta(); toast("Pronto, você está dentro."); }).catch(function (e) { er.textContent = e.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : e.message; b.disabled = false; b.textContent = S.auth === "criar" ? "Criar conta" : "Entrar"; });
  }

  /* ---------- Rebanho ---------- */
  function linhaAnimal(a) {
    var p = Rebanho.pos(a.id), id = Rebanho.idade(a.nascimento);
    var tg = p.status !== "ativo" ? '<span class="tag">' + SIT[p.status] + '</span>' : p.emCarencia ? '<span class="tag amb">Carência</span>' : "";
    return '<div class="row"><button type="button" class="item" data-animal="' + a.id + '"><span class="ico" aria-hidden="true">' + (ICO[a.categoria] || "🐄") + '</span><span class="tx"><b class="br">' + esc(a.brinco) + (a.nome ? " · " + esc(a.nome) : "") + '</b><small>' + esc(a.categoria) + (a.sexo === "F" ? " · fêmea" : " · macho") + (id ? " · " + id : "") + '</small><small>' + (p.pasto ? esc(p.pasto) : "Sem pasto") + (p.peso ? " · " + fmt(p.peso) + " kg" : "") + '</small></span>' + tg + '</button>' + (p.status === "ativo" ? '<button type="button" class="mini" data-pesar="' + a.id + '" aria-label="Pesar o animal ' + esc(a.brinco) + '">Pesar</button>' : "") + '</div>';
  }
  function listaRebanho() {
    var l = Rebanho.animais({ q: S.q, pasto: S.fPasto, status: S.fSit });
    return l.length ? l.map(linhaAnimal).join("") : '<div class="vazio"><p>Nenhum animal encontrado.</p></div>';
  }
  function telaRebanho() {
    var r = Rebanho.resumo(), vazio = !Rebanho.animais().length;
    app.innerHTML = '<section class="cards"><div class="num"><b>' + r.ativos + '</b><span>animais no rebanho</span></div><div class="num"><b>' + (r.pesoMedio ? fmt(r.pesoMedio) + " kg" : "—") + '</b><span>peso médio</span></div><div class="num ' + (r.alertas ? "bad" : "ok") + '"><b>' + r.alertas + '</b><span>alertas</span></div></section>' +
      '<div class="topo2"><h1>Rebanho</h1><button type="button" class="btn primary" data-novoanimal>Novo animal</button></div>' +
      (vazio ? '<div class="vazio"><b>Cadastre o primeiro animal</b><p>Cada animal tem um brinco. Depois você registra pesagens, vacinas e mudanças de pasto.</p><div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-novoanimal>Novo animal</button>' + (Rebanho.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div></div>' :
        (r.porPasto.length > 1 ? '<div class="pastos">' + r.porPasto.map(function (p) { return '<button type="button" data-pasto="' + esc(p.nome) + '" aria-pressed="' + (S.fPasto === p.nome) + '"><b>' + p.n + '</b><span>' + esc(p.nome) + '</span></button>'; }).join("") + '</div>' : "") +
        '<div class="filtros"><label style="margin:0">Buscar<input id="busca" type="search" placeholder="Brinco, nome ou raça" value="' + esc(S.q) + '"></label><label style="margin:0">Situação<select id="fs">' + Object.keys(SIT).map(function (k) { return '<option value="' + k + '"' + (S.fSit === k ? " selected" : "") + '>' + SIT[k] + '</option>'; }).join("") + '</select></label></div><div id="lista">' + listaRebanho() + '</div>');
  }
  function telaAnimal(a) {
    if (!a || a.deleted) { S.aid = null; return pinta(); }
    var p = Rebanho.pos(a.id), ativo = p.status === "ativo", h = Rebanho.hoje();
    var prox = Object.keys(p.prox).map(function (k) { return p.prox[k]; }).sort(function (x, y) { return x.data < y.data ? -1 : 1; });
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-voltar>← Voltar</button></div><section class="bloco cab"><div class="topo2"><h1>Brinco ' + esc(a.brinco) + '</h1>' + (ativo ? "" : '<span class="tag">' + SIT[p.status] + ' em ' + Rebanho.dataBr(p.saida.data) + '</span>') + '</div>' +
      '<p>' + esc(a.nome ? a.nome + " · " : "") + esc(a.categoria) + " · " + (a.sexo === "F" ? "fêmea" : "macho") + (a.raca ? " · " + esc(a.raca) : "") + '</p><p>' + (a.nascimento ? "Nasceu em " + Rebanho.dataBr(a.nascimento) + " (" + Rebanho.idade(a.nascimento) + ")" : "Nascimento não informado") + '</p>' +
      '<p>' + (a.origem === "comprado" ? "Comprado" + (Rebanho.pode("venda") && a.custo_compra ? " por " + rs(a.custo_compra) : "") : "Nascido na fazenda") + (a.mae_brinco ? " · mãe: brinco " + esc(a.mae_brinco) : "") + '</p><p>Pasto: <b>' + esc(p.pasto || "não informado") + '</b></p>' +
      '<div class="tres" style="margin-top:12px"><div><b>' + (p.peso ? fmt(p.peso) + " kg" : "—") + '</b><span>' + (p.pesoData ? "em " + Rebanho.dataBr(p.pesoData) : "sem pesagem") + '</span></div><div><b>' + (p.gmd == null ? "—" : fmt(p.gmd, 2) + " kg") + '</b><span>ganho por dia</span></div><div><b>' + (p.ganho == null ? "—" : (p.ganho >= 0 ? "+" : "") + fmt(p.ganho) + " kg") + '</b><span>desde a 1ª pesagem</span></div></div>' +
      (p.emCarencia ? '<div class="faixa">Em carência até ' + Rebanho.dataBr(p.carenciaAte) + '. Não venda nem abata antes disso.</div>' : "") +
      (prox.length ? '<p style="margin-top:8px">' + prox.map(function (x) { return "Reforço de <b>" + esc(x.produto) + "</b>: " + Rebanho.dataBr(x.data) + (x.data < h ? " (atrasado)" : ""); }).join("<br>") + '</p>' : "") +
      (a.obs ? '<p style="margin-top:8px">' + esc(a.obs) + '</p>' : "") + (Rebanho.pode("editar") ? '<button type="button" class="btn leve" style="margin-top:10px" data-edanimal>Editar animal</button>' : "") + '</section>' +
      (ativo ? '<div class="acoes"><button type="button" class="btn primary" data-pesar="' + a.id + '">Registrar pesagem</button><div class="grupo"><button type="button" class="btn" data-ev="vacina" data-an="' + a.id + '">Vacina</button><button type="button" class="btn" data-ev="tratamento" data-an="' + a.id + '">Tratamento</button></div><button type="button" class="btn" data-ev="movimentacao" data-an="' + a.id + '">Mudar de pasto</button><div class="grupo">' + (Rebanho.pode("venda") ? '<button type="button" class="btn leve" data-ev="venda" data-an="' + a.id + '">Registrar venda</button>' : "") + '<button type="button" class="btn leve perigo" data-ev="morte" data-an="' + a.id + '">Registrar morte</button></div></div>' : "") +
      '<h2 class="sec">Histórico</h2>' + (p.eventos.length ? '<section class="bloco">' + p.eventos.map(linhaEv).join("") + '</section>' : '<div class="vazio"><p>Nenhum registro ainda.</p></div>') +
      (Rebanho.pode("editar") ? '<div class="acoes" style="margin-top:16px"><button type="button" class="btn leve perigo" data-delanimal>Excluir animal</button></div>' : "");
  }
  function linhaEv(e) {
    var d = e.tipo === "pesagem" ? fmt(e.peso_kg) + " kg" : e.tipo === "vacina" || e.tipo === "tratamento" ? esc(e.produto) + (e.dose ? " · " + esc(e.dose) : "") + (e.carencia_dias ? " · carência " + e.carencia_dias + " d" : "") : e.tipo === "movimentacao" ? "→ " + esc(e.destino) : e.tipo === "venda" ? esc(e.destino || "Venda") + (Rebanho.pode("venda") && e.valor ? " · " + rs(e.valor) : "") : esc(e.obs || "Morte");
    return '<div class="mov"><span class="tx"><b>' + esc(Rebanho.TIPOS[e.tipo]) + '</b><small>' + Rebanho.dataBr(e.data) + (e.responsavel ? " · " + esc(e.responsavel) : "") + (e.proximo ? " · reforço " + Rebanho.dataBr(e.proximo) : "") + '</small></span><span class="q">' + d + '</span>' + (Rebanho.pode("editar") ? '<button type="button" class="x" data-delev="' + e.id + '" aria-label="Excluir registro">×</button>' : "") + '</div>';
  }
  function formAnimal() {
    var a = S.form.id ? Rebanho.animal(S.form.id) : null, g = Rebanho.pode("venda");
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-cancelar>← Voltar</button></div><section class="bloco"><h1 style="margin-bottom:12px">' + (a ? "Editar animal" : "Novo animal") + '</h1><p class="erro" id="erro" role="alert"></p>' +
      '<div class="dupla"><label>Brinco<input id="a-brinco" maxlength="20" value="' + esc(a ? a.brinco : "") + '" inputmode="text" autocomplete="off"></label><label>Nome (opcional)<input id="a-nome" maxlength="40" value="' + esc(a ? a.nome : "") + '"></label></div>' +
      '<div class="dupla"><label>Sexo<select id="a-sexo"><option value="">Escolha</option><option value="F"' + (a && a.sexo === "F" ? " selected" : "") + '>Fêmea</option><option value="M"' + (a && a.sexo === "M" ? " selected" : "") + '>Macho</option></select></label><label>Categoria<select id="a-cat">' + Rebanho.CATS.map(function (c) { return '<option' + (a && a.categoria === c ? " selected" : "") + '>' + esc(c) + '</option>'; }).join("") + '</select></label></div>' +
      '<div class="dupla"><label>Raça<input id="a-raca" maxlength="40" value="' + esc(a ? a.raca : "") + '" placeholder="Nelore"></label><label>Nascimento<input id="a-nasc" type="date" value="' + esc(a && a.nascimento ? a.nascimento : "") + '"></label></div>' +
      '<div class="dupla"><label>Origem<select id="a-orig"><option value="nascido"' + (a && a.origem === "nascido" ? " selected" : "") + '>Nascido na fazenda</option><option value="comprado"' + (a && a.origem === "comprado" ? " selected" : "") + '>Comprado</option></select></label><label>Brinco da mãe<input id="a-mae" maxlength="20" value="' + esc(a ? a.mae_brinco : "") + '"></label></div>' +
      '<label>Pasto<input id="a-pasto" maxlength="40" list="dl-pasto" value="' + esc(a ? a.pasto : "") + '" placeholder="Pasto da Sede"></label>' + (a ? "" : '<label>Peso de entrada (kg, opcional)<input id="a-peso" inputmode="decimal"></label>') +
      (g ? '<label>Valor pago na compra (R$)<input id="a-custo" inputmode="decimal" value="' + esc(a && a.custo_compra ? String(a.custo_compra).replace(".", ",") : "") + '"></label>' : "") +
      '<label>Observação<textarea id="a-obs" rows="2" maxlength="200">' + esc(a ? a.obs : "") + '</textarea></label><button type="button" class="btn primary block" data-salvaranimal>Salvar animal</button></section><datalist id="dl-pasto">' + Rebanho.pastos().map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + '</datalist>';
  }

  /* ---------- Registrar evento ---------- */
  function guardaReg() {
    var g = function (id) { var e = $(id); return e ? e.value : undefined; }, r = S.reg;
    ["tipo", "alvo", "data", "pasto", "brinco", "peso", "produto", "dose", "carencia", "proximo", "destino", "valor", "resp", "obs"].forEach(function (k) { var v = g("#e-" + k); if (v !== undefined) r[k] = v; });
  }
  function formEv() {
    var f = S.form, aba = !!f.aba, r = S.reg, an = f.animal ? Rebanho.animal(f.animal) : null;
    if (!aba) { r.tipo = f.tipo; r.alvo = "animal"; r.brinco = an ? an.brinco : ""; }
    var tipos = Object.keys(Rebanho.TIPOS).filter(function (k) { return k !== "venda" || Rebanho.pode("venda"); }), t = r.tipo || "pesagem", lote = aba && r.alvo === "lote" && ["vacina", "tratamento", "movimentacao"].indexOf(t) >= 0;
    if (aba && r.alvo === "lote" && !lote) r.alvo = "animal";
    var alvo = aba ? '<label>Para quem<select id="e-alvo"><option value="animal">Um animal</option>' + (["vacina", "tratamento", "movimentacao"].indexOf(t) >= 0 ? '<option value="lote"' + (lote ? " selected" : "") + '>Todos de um pasto</option>' : "") + '</select></label>' : "";
    var quem = lote ? '<label>Pasto<select id="e-pasto">' + Rebanho.pastos().map(function (p) { return '<option' + (r.pasto === p ? " selected" : "") + '>' + esc(p) + '</option>'; }).join("") + '</select></label>' :
      (aba ? '<label>Brinco<input id="e-brinco" list="dl-brinco" autocomplete="off" value="' + esc(r.brinco || "") + '" placeholder="Digite o número do brinco"></label>' : '<p class="sync-i">Animal: <b>brinco ' + esc(an ? an.brinco : "") + '</b></p>');
    var c = t === "pesagem" ? '<label>Peso (kg)<input id="e-peso" inputmode="decimal" value="' + esc(r.peso || "") + '"></label>' :
      t === "vacina" || t === "tratamento" ? '<label>Produto<input id="e-produto" maxlength="60" list="dl-prod" value="' + esc(r.produto || "") + '" placeholder="' + (t === "vacina" ? "Aftosa" : "Ivermectina") + '"></label><div class="dupla"><label>Dose<input id="e-dose" maxlength="30" value="' + esc(r.dose || "") + '" placeholder="2 mL"></label><label>Carência (dias)<input id="e-carencia" inputmode="numeric" value="' + esc(r.carencia || "") + '" placeholder="0"></label></div><label>Reforço em (opcional)<input id="e-proximo" type="date" value="' + esc(r.proximo || "") + '"></label>' :
      t === "movimentacao" ? '<label>Pasto de destino<input id="e-destino" maxlength="40" list="dl-pasto" value="' + esc(r.destino || "") + '"></label>' :
      t === "venda" ? '<label>Comprador<input id="e-destino" maxlength="60" value="' + esc(r.destino || "") + '"></label><label>Valor (R$)<input id="e-valor" inputmode="decimal" value="' + esc(r.valor || "") + '"></label>' : '<label>O que aconteceu<input id="e-obs" maxlength="200" value="' + esc(r.obs || "") + '"></label>';
    var h = Rebanho.D().animais.filter(function (x) { return !x.deleted; });
    app.innerHTML = (aba ? "" : '<div class="bar"><button type="button" class="btn" data-cancelar>← Voltar</button></div>') + '<section class="bloco"><h1 style="margin-bottom:12px">' + (aba ? "Registrar" : esc(Rebanho.TIPOS[t])) + '</h1><p class="erro" id="erro" role="alert"></p>' +
      '<div class="dupla"><label>Tipo<select id="e-tipo"' + (aba ? "" : " disabled") + '>' + tipos.map(function (k) { return '<option value="' + k + '"' + (k === t ? " selected" : "") + '>' + Rebanho.TIPOS[k] + '</option>'; }).join("") + '</select></label><label>Data<input id="e-data" type="date" value="' + esc(r.data || Rebanho.hoje()) + '" max="' + Rebanho.hoje() + '"></label></div>' + alvo + quem + c +
      (["vacina", "tratamento", "pesagem", "movimentacao"].indexOf(t) >= 0 ? '<label>Responsável<input id="e-resp" maxlength="40" value="' + esc(r.resp != null ? r.resp : (Rebanho.perfil().nome || "")) + '"></label>' : "") +
      '<button type="button" class="btn primary block" data-salvarev>' + (lote ? "Registrar em todos do pasto" : "Salvar") + '</button></section>' +
      '<datalist id="dl-brinco">' + h.map(function (x) { return '<option value="' + esc(x.brinco) + '">'; }).join("") + '</datalist><datalist id="dl-prod">' + Rebanho.produtos().map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + '</datalist><datalist id="dl-pasto">' + Rebanho.pastos().map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + '</datalist>';
  }
  function dadosEv() {
    var r = S.reg, g = function (k) { return r[k]; };
    return { tipo: g("tipo"), data: g("data") || Rebanho.hoje(), peso_kg: g("peso"), produto: g("produto"), dose: g("dose"), carencia_dias: g("carencia"), proximo: g("proximo"), destino: g("destino"), valor: g("valor"), responsavel: g("resp"), obs: g("obs"), pasto: g("pasto") };
  }

  /* ---------- Alertas ---------- */
  function telaAlertas() {
    var a = Rebanho.alertas(), h = Rebanho.hoje();
    var alvo = function (x, esq, dir) { return '<button type="button" class="alvo" data-animal="' + x.id + '"><span><b>Brinco ' + esc(x.brinco) + '</b><small>' + esq + '</small></span>' + dir + '</button>'; };
    app.innerHTML = '<div class="topo2"><h1>Alertas</h1></div>' + (!a.total ? '<div class="vazio"><b>Nada para resolver</b><p>Nenhum animal em carência, sem reforço ou sem pesagem.</p></div>' : "") +
      (a.dup.length ? '<h2 class="sec bad">Brinco repetido (conferir)</h2>' + a.dup.map(function (x) { return alvo(x, esc(x.categoria), '<span class="tag neg">Repetido</span>'); }).join("") : "") +
      (a.carencia.length ? '<h2 class="sec bad">Em carência (não vender nem abater)</h2>' + a.carencia.map(function (x) { return alvo(x.a, esc(x.a.categoria) + " · " + esc(Rebanho.pos(x.a.id).pasto), '<span class="tag amb">até ' + Rebanho.dataBr(x.ate) + '</span>'); }).join("") : "") +
      (a.reforco.length ? '<h2 class="sec">Reforço de vacina ou tratamento</h2>' + a.reforco.map(function (x) { return alvo(x.a, esc(x.produto), '<span class="tag ' + (x.atrasado ? "red" : "amb") + '">' + (x.atrasado ? "Atrasado " : "") + Rebanho.dataBr(x.data) + '</span>'); }).join("") : "") +
      (a.semPeso.length ? '<h2 class="sec">Sem pesagem há mais de ' + Rebanho.AV_PESO + ' dias</h2>' + a.semPeso.slice(0, 30).map(function (x) { return alvo(x.a, x.ultima ? "Última pesagem: " + Rebanho.dataBr(x.ultima) : "Nunca pesado", '<span class="tag">Pesar</span>'); }).join("") : "");
  }

  /* ---------- Ajustes ---------- */
  function telaAjustes() {
    var D = Rebanho.D(), p = Rebanho.perfil(), nuvem = Rebanho.logado(), vazio = !D.animais.length && !D.eventos.length, r = Rebanho.resumo();
    app.innerHTML = '<div class="topo2"><h1>Ajustes</h1></div>' +
      (nuvem ? '<section class="bloco"><h2>Conta</h2><p><b>' + esc(D.sess.user.email) + '</b></p><p>Perfil: ' + esc(Rebanho.ROLES[p.role] || p.role) + '</p><p class="sync-i">' + esc(Rebanho.estado.msg || "") + (Rebanho.pendentes() ? " " + Rebanho.pendentes() + " alteração(ões) esperando envio." : "") + '</p><div class="acoes"><button type="button" class="btn primary" data-sync>Sincronizar agora</button><button type="button" class="btn leve" data-sair>Sair</button></div></section>' :
        '<section class="bloco"><h2>Dados neste aparelho</h2><p>' + (Rebanho.nuvemConfigurada() ? "Você está usando só neste aparelho." : "A nuvem ainda não foi configurada. Veja o README para ligar o Supabase.") + '</p>' + (Rebanho.nuvemConfigurada() ? '<button type="button" class="btn block" data-entrarnuvem>Entrar na nuvem</button>' : "") + '</section>') +
      (Rebanho.pode("editar") && !nuvem ? '<section class="bloco"><h2>Propriedade</h2><label>Nome da fazenda<input id="x-nome" maxlength="50" value="' + esc(D.cfg.nome) + '"></label><button type="button" class="btn block" data-salvarnome>Salvar nome</button></section>' : "") +
      (r.vendidos || r.mortos ? '<section class="bloco"><h2>Saídas do rebanho</h2><p>' + r.vendidos + ' vendido(s) · ' + r.mortos + ' morto(s). Veja em Rebanho, filtro Situação.</p></section>' : "") +
      '<section class="bloco"><h2>Planilhas</h2><div class="acoes"><button type="button" class="btn" data-csv="rebanho">Baixar rebanho (CSV)</button><button type="button" class="btn" data-csv="eventos">Baixar histórico completo (CSV)</button></div></section>' +
      (!nuvem ? '<section class="bloco"><h2>Cópia de segurança</h2><div class="acoes"><button type="button" class="btn" data-exportar>Baixar cópia dos dados</button><label class="btn" style="margin:0;cursor:pointer">Restaurar cópia<input id="x-imp" type="file" accept="application/json,.json" hidden></label>' + (vazio ? '<button type="button" class="btn leve" data-demo>Carregar exemplos</button>' : '<button type="button" class="btn leve perigo" data-limpar>Apagar tudo deste aparelho</button>') + '</div></section>' : "") +
      '<p class="dica">Este app organiza o histórico do rebanho por brinco. Ele não emite GTA, não se conecta a órgão de defesa sanitária e não substitui o controle oficial de vacinação nem o receituário do veterinário. Respeite sempre a carência indicada na bula.</p>';
  }

  /* ---------- ações ---------- */
  function baixar(nome, txt, tipo) { var b = new Blob([txt], { type: tipo }), u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
  function abreEv(tipo, an) { S.reg = { tipo: tipo, alvo: "animal", data: "" }; S.form = { k: "ev", tipo: tipo, animal: an }; pinta(); window.scrollTo(0, 0); }

  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-tab],[data-animal],[data-pesar],[data-ev],[data-pasto],[data-novoanimal],[data-edanimal],[data-delanimal],[data-delev],[data-voltar],[data-cancelar],[data-salvaranimal],[data-salvarev],[data-demo],[data-limpar],[data-exportar],[data-csv],[data-sync],[data-sair],[data-entrar],[data-troca],[data-local],[data-entrarnuvem],[data-salvarnome]"); if (!el) return;
    var d = el.dataset, r, has = function (k) { return el.hasAttribute(k); };
    if (d.tab) return ir(d.tab);
    if (d.animal) { S.aid = d.animal; S.form = null; pinta(); return window.scrollTo(0, 0); }
    if (d.pesar) return abreEv("pesagem", d.pesar);
    if (d.ev) return abreEv(d.ev, d.an);
    if (has("data-pasto")) { S.fPasto = S.fPasto === d.pasto ? "" : d.pasto; return pinta(); }
    if (has("data-voltar")) { S.aid = null; return pinta(); }
    if (has("data-cancelar")) { S.form = null; return pinta(); }
    if (has("data-novoanimal")) { S.form = { k: "animal" }; pinta(); return window.scrollTo(0, 0); }
    if (has("data-edanimal")) { S.form = { k: "animal", id: S.aid }; pinta(); return window.scrollTo(0, 0); }
    if (has("data-salvaranimal")) {
      var g = function (i) { return ($(i) || {}).value; };
      var da = { brinco: g("#a-brinco"), nome: g("#a-nome"), sexo: g("#a-sexo"), categoria: g("#a-cat"), raca: g("#a-raca"), nascimento: g("#a-nasc"), origem: g("#a-orig"), mae_brinco: g("#a-mae"), pasto: g("#a-pasto"), peso: g("#a-peso"), custo_compra: g("#a-custo"), obs: g("#a-obs") };
      r = S.form.id ? Rebanho.animalUpd(S.form.id, da) : Rebanho.animalAdd(da); if (r.erro) { $("#erro").textContent = r.erro; return; }
      S.form = null; pinta(); toast("Animal salvo."); return agendaSync();
    }
    if (has("data-salvarev")) {
      var aba = !!(S.form ? S.form.aba : true) && S.tab === "registrar" && !S.aid; guardaReg(); var dm = dadosEv(), msg;
      if (S.reg.alvo === "lote" && aba) { r = Rebanho.evLote(dm); if (!r.erro) msg = Rebanho.TIPOS[dm.tipo] + " registrada em " + r.n + " animais."; }
      else {
        var an = aba ? Rebanho.porBrinco(S.reg.brinco) : Rebanho.animal(S.form.animal); if (!an) { $("#erro").textContent = aba ? "Não achei esse brinco. Confira o número." : "Animal não encontrado."; return; }
        dm.animal = an.id; r = Rebanho.evAdd(dm); if (!r.erro) { var pp = Rebanho.pos(an.id); msg = Rebanho.TIPOS[dm.tipo] + " registrada no brinco " + an.brinco + (dm.tipo === "pesagem" ? ": " + fmt(dm.peso_kg === "" ? 0 : Rebanho.num(dm.peso_kg)) + " kg" + (pp.gmd != null ? " (ganho de " + fmt(pp.gmd, 2) + " kg por dia)" : "") + "." : "."); }
      }
      if (r.erro) { $("#erro").textContent = r.erro; return; }
      if (aba) { var keep = { tipo: S.reg.tipo, alvo: S.reg.alvo, data: S.reg.data, pasto: S.reg.pasto, produto: S.reg.produto, dose: S.reg.dose, carencia: S.reg.carencia, proximo: S.reg.proximo, destino: S.reg.destino, resp: S.reg.resp }; S.reg = keep; S.form = null; pinta(); } else { S.form = null; pinta(); }
      toast(msg); return agendaSync();
    }
    if (has("data-delanimal")) { if (confirm("Excluir este animal e todo o histórico dele?")) { Rebanho.animalDel(S.aid); S.aid = null; pinta(); toast("Animal excluído."); agendaSync(); } return; }
    if (d.delev) { if (confirm("Excluir este registro? A situação do animal será recalculada.")) { Rebanho.evDel(d.delev); pinta(); toast("Registro excluído."); agendaSync(); } return; }
    if (has("data-demo")) { Rebanho.demo(); pinta(); return toast("Exemplos carregados."); }
    if (has("data-limpar")) { if (confirm("Apagar todos os dados deste aparelho? Isso não pode ser desfeito.")) { Rebanho.limparTudo(); pinta(); toast("Dados apagados."); } return; }
    if (has("data-exportar")) return baixar("rebanho-copia.json", Rebanho.exportar(), "application/json");
    if (d.csv) return baixar(d.csv === "eventos" ? "historico-rebanho.csv" : "rebanho.csv", d.csv === "eventos" ? Rebanho.csvEventos() : Rebanho.csvRebanho(), "text/csv;charset=utf-8");
    if (has("data-sync")) { toast("Sincronizando..."); return Rebanho.sincronizar().then(function (ok) { pinta(); toast(ok ? "Sincronizado." : (Rebanho.estado.msg || "Não sincronizou.")); }); }
    if (has("data-sair")) { if (confirm("Sair da conta? Alterações ainda não enviadas serão perdidas neste aparelho.")) { Rebanho.sair(); S.aid = null; pinta(); } return; }
    if (has("data-troca")) { S.auth = S.auth === "criar" ? "entrar" : "criar"; return pinta(); }
    if (has("data-entrar")) return fazLogin();
    if (has("data-local")) { Rebanho.setModo("local"); S.tab = "rebanho"; return pinta(); }
    if (has("data-entrarnuvem")) { Rebanho.setModo(""); return pinta(); }
    if (has("data-salvarnome")) { Rebanho.D().cfg.nome = $("#x-nome").value.trim().slice(0, 50); Rebanho.salvar(); pinta(); return toast("Nome salvo."); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "fs") { S.fSit = t.value; return pinta(); }
    if (t.id === "e-tipo" || t.id === "e-alvo") { guardaReg(); return S.form ? formEv() : pinta(); }
    if (t.id === "x-imp" && t.files && t.files[0]) { var fr = new FileReader(); fr.onload = function () { try { Rebanho.importar(fr.result); pinta(); toast("Cópia restaurada."); } catch (er) { toast("Arquivo inválido."); } }; fr.readAsText(t.files[0]); }
  });
  document.addEventListener("input", function (e) { if (e.target.id === "busca") { S.q = e.target.value; $("#lista").innerHTML = listaRebanho(); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.target.id === "l-senha" || e.target.id === "l-email")) { e.preventDefault(); fazLogin(); } });
  window.addEventListener("online", function () { Rebanho.sincronizar(); });
  setInterval(function () { if (!S.form && S.tab !== "registrar") Rebanho.sincronizar(); }, 60000);
  ir("rebanho"); if (Rebanho.logado()) Rebanho.sincronizar();
})();
