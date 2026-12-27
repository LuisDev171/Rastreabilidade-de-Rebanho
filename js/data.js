/* Rastreabilidade de Rebanho | dados, regras e sincronização.
   Tudo é salvo primeiro no aparelho (funciona sem internet) e sincroniza com a nuvem (Supabase) quando há login e sinal. */
var Rebanho = (function () {
  var K = "agro-rebanho-v1", D, CFG = window.AGRO_CONFIG || {}, DIA = 86400000;
  var CATS = ["Bezerro(a)", "Novilho(a)", "Garrote", "Boi", "Vaca", "Touro", "Outro"];
  var TIPOS = { pesagem: "Pesagem", vacina: "Vacina", tratamento: "Tratamento", movimentacao: "Mudança de pasto", venda: "Venda", morte: "Morte" };
  var ROLES = { dono: "Dono", gerente: "Gerente", campo: "Campo" };
  var AV_REFORCO = 15, AV_PESO = 90;
  var estado = { sync: "", msg: "", rodando: false };

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  }
  function novo() { return { cfg: { nome: "" }, animais: [], eventos: [], outbox: [], lastSync: "", sess: null, modo: "" }; }
  function carregar() { try { var x = JSON.parse(localStorage.getItem(K)); if (x && x.cfg && Array.isArray(x.animais) && Array.isArray(x.eventos)) { x.outbox = x.outbox || []; return x; } } catch (e) {} return novo(); }
  function salvar() { try { localStorage.setItem(K, JSON.stringify(D)); return true; } catch (e) { return false; } }
  D = carregar();

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(ts) { var d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function hoje() { return iso(Date.now()); }
  function mais(data, dias) { return iso(new Date(data + "T12:00:00").getTime() + dias * DIA); }
  function dias(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DIA); }
  function valida(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && iso(new Date(s + "T12:00:00")) === s; }
  function dataBr(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; }
  function num(v) { var t = String(v == null ? "" : v).trim(); if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", "."); else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); var n = parseFloat(t); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function rs(v) { return "R$ " + r2(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmt(v, c) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: c == null ? 1 : c }); }
  function idade(nasc) {
    if (!valida(nasc)) return ""; var m = Math.floor(dias(nasc, hoje()) / 30.4375); if (m < 0) return ""; if (m < 12) return m + (m === 1 ? " mês" : " meses");
    var a = Math.floor(m / 12), r = m % 12; return a + (a === 1 ? " ano" : " anos") + (r ? " e " + r + (r === 1 ? " mês" : " meses") : "");
  }

  /* ---------- perfil e permissões ---------- */
  function perfil() { return D.sess && D.sess.perfil ? D.sess.perfil : { role: "dono", nome: "", propriedade_id: "local" }; }
  function role() { return perfil().role; }
  function gestao() { var r = role(); return r === "dono" || r === "gerente"; }
  function pode(acao) { if (acao === "campo") return true; return gestao(); } // custo, venda, editar, excluir
  function propId() { return perfil().propriedade_id; }
  function nuvemConfigurada() { return !!(CFG.url && CFG.anon); }
  function logado() { return !!(D.sess && D.sess.token); }
  function modo() { return D.modo; }
  function setModo(m) { D.modo = m; salvar(); }
  function marca(tabela, id) { if (!D.outbox.some(function (o) { return o.t === tabela && o.id === id; })) D.outbox.push({ t: tabela, id: id }); }
  function agora() { return new Date().toISOString(); }

  /* ---------- situação de cada animal, calculada a partir do histórico ---------- */
  function rank(e) { return e.tipo === "venda" || e.tipo === "morte" ? 1 : 0; }
  function ordem(a, b) { if (a.data !== b.data) return a.data < b.data ? -1 : 1; if (rank(a) !== rank(b)) return rank(a) - rank(b); if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? -1 : 1; return a.id < b.id ? -1 : 1; }
  var cache = null, cv = -1, ver = 0;
  function tocou() { ver++; }
  function calc() {
    if (cache && cv === ver) return cache;
    var por = {}; D.animais.forEach(function (a) { if (!a.deleted) por[a.id] = { pasto: a.pasto || "", peso: 0, pesoData: "", pesagens: [], carenciaAte: "", prox: {}, status: "ativo", saida: null, eventos: [] }; });
    D.eventos.filter(function (e) { return !e.deleted && por[e.animal_id]; }).sort(ordem).forEach(function (e) {
      var x = por[e.animal_id]; x.eventos.push(e);
      if (e.tipo === "pesagem") { x.pesagens.push({ data: e.data, peso: e.peso_kg }); x.peso = e.peso_kg; x.pesoData = e.data; }
      else if (e.tipo === "movimentacao") x.pasto = e.destino;
      else if (e.tipo === "vacina" || e.tipo === "tratamento") {
        if (e.carencia_dias > 0) { var ate = mais(e.data, e.carencia_dias); if (ate > x.carenciaAte) x.carenciaAte = ate; }
        var k = (e.produto || "").toLowerCase(); if (e.proximo) x.prox[k] = { produto: e.produto, data: e.proximo }; else delete x.prox[k];
      } else if (e.tipo === "venda" || e.tipo === "morte") { if (x.status === "ativo") { x.status = e.tipo === "venda" ? "vendido" : "morto"; x.saida = e; } }
    });
    Object.keys(por).forEach(function (k) {
      var x = por[k], p = x.pesagens, n = p.length; x.gmd = null; x.ganho = null;
      if (n >= 2 && dias(p[n - 2].data, p[n - 1].data) > 0) x.gmd = r2((p[n - 1].peso - p[n - 2].peso) / dias(p[n - 2].data, p[n - 1].data));
      if (n >= 2) x.ganho = r1(p[n - 1].peso - p[0].peso);
      x.emCarencia = !!x.carenciaAte && x.carenciaAte > hoje(); x.eventos.reverse();
    });
    cache = por; cv = ver; return por;
  }
  function pos(id) { return calc()[id] || { pasto: "", peso: 0, pesagens: [], prox: {}, status: "ativo", eventos: [], emCarencia: false, carenciaAte: "", gmd: null }; }
  function animal(id) { return D.animais.find(function (a) { return a.id === id; }); }
  function porBrinco(b) { b = String(b || "").trim().toLowerCase(); return D.animais.find(function (a) { return !a.deleted && a.brinco.toLowerCase() === b; }); }
  function animais(f) {
    f = f || {}; calc(); var q = (f.q || "").trim().toLowerCase();
    return D.animais.filter(function (a) { if (a.deleted) return false; var p = pos(a.id); return (!f.status || p.status === f.status) && (!f.pasto || p.pasto === f.pasto) && (!q || a.brinco.toLowerCase().indexOf(q) >= 0 || (a.nome || "").toLowerCase().indexOf(q) >= 0 || (a.raca || "").toLowerCase().indexOf(q) >= 0); })
      .sort(function (a, b) { return a.brinco.localeCompare(b.brinco, "pt-BR", { numeric: true }); });
  }
  function pastos() { var s = {}; D.animais.forEach(function (a) { if (!a.deleted) { var p = pos(a.id); if (p.status === "ativo" && p.pasto) s[p.pasto] = 1; } }); D.eventos.forEach(function (e) { if (!e.deleted && e.tipo === "movimentacao" && e.destino) s[e.destino] = s[e.destino] || 0; }); return Object.keys(s).sort(); }
  function produtos() { var s = {}; D.eventos.forEach(function (e) { if (!e.deleted && e.produto) s[e.produto] = 1; }); return Object.keys(s).sort(); }

  function alertas() {
    var h = hoje(), lim = mais(h, AV_REFORCO), carencia = [], reforco = [], semPeso = [], dup = [], vistos = {};
    animais({ status: "ativo" }).forEach(function (a) {
      var p = pos(a.id);
      if (p.emCarencia) carencia.push({ a: a, ate: p.carenciaAte });
      Object.keys(p.prox).forEach(function (k) { if (p.prox[k].data <= lim) reforco.push({ a: a, produto: p.prox[k].produto, data: p.prox[k].data, atrasado: p.prox[k].data < h }); });
      if (!p.pesoData || dias(p.pesoData, h) > AV_PESO) semPeso.push({ a: a, ultima: p.pesoData });
    });
    animais().forEach(function (a) { var k = a.brinco.toLowerCase(); if (vistos[k]) dup.push(a); vistos[k] = 1; });
    reforco.sort(function (a, b) { return a.data < b.data ? -1 : 1; }); carencia.sort(function (a, b) { return a.ate < b.ate ? -1 : 1; });
    return { carencia: carencia, reforco: reforco, semPeso: semPeso, dup: dup, total: reforco.length + dup.length + semPeso.length + carencia.length };
  }
  function resumo() {
    var at = animais({ status: "ativo" }), soma = 0, np = 0, g = 0, ng = 0, porPasto = {}, porCat = {};
    at.forEach(function (a) { var p = pos(a.id); if (p.peso) { soma += p.peso; np++; } if (p.gmd != null) { g += p.gmd; ng++; } porPasto[p.pasto || "Sem pasto"] = (porPasto[p.pasto || "Sem pasto"] || 0) + 1; porCat[a.categoria] = (porCat[a.categoria] || 0) + 1; });
    var l = function (o) { return Object.keys(o).map(function (k) { return { nome: k, n: o[k] }; }).sort(function (a, b) { return b.n - a.n; }); };
    return { ativos: at.length, pesoMedio: np ? r1(soma / np) : 0, gmdMedio: ng ? r2(g / ng) : null, porPasto: l(porPasto), porCat: l(porCat), alertas: alertas().total, vendidos: animais({ status: "vendido" }).length, mortos: animais({ status: "morto" }).length };
  }

  /* ---------- cadastro e eventos ---------- */
  function dadosAnimal(d) {
    var nasc = String(d.nascimento || "").trim();
    return { brinco: String(d.brinco || "").trim().slice(0, 20), nome: String(d.nome || "").trim().slice(0, 40), sexo: d.sexo === "F" ? "F" : d.sexo === "M" ? "M" : "", categoria: CATS.indexOf(d.categoria) >= 0 ? d.categoria : "Outro", raca: String(d.raca || "").trim().slice(0, 40), nascimento: nasc, origem: d.origem === "comprado" ? "comprado" : "nascido", mae_brinco: String(d.mae_brinco || "").trim().slice(0, 20), pasto: String(d.pasto || "").trim().slice(0, 40), custo_compra: gestao() ? r2(num(d.custo_compra)) : 0, obs: String(d.obs || "").trim().slice(0, 200) };
  }
  function checaAnimal(x, id) {
    if (!x.brinco) return "Digite o número do brinco."; if (!x.sexo) return "Escolha o sexo.";
    if (x.nascimento && (!valida(x.nascimento) || x.nascimento > hoje())) return "Data de nascimento inválida.";
    var dup = animais().some(function (a) { return a.id !== id && a.brinco.toLowerCase() === x.brinco.toLowerCase(); }); if (dup) return "Já existe um animal com o brinco " + x.brinco + ".";
    return "";
  }
  function animalAdd(d) {
    var x = dadosAnimal(d), er = checaAnimal(x, ""); if (er) return { erro: er };
    var peso = num(d.peso); if (d.peso !== undefined && String(d.peso).trim() !== "" && !(peso > 0 && peso <= 2000)) return { erro: "Peso inválido." };
    var a = { id: uuid(), propriedade_id: propId(), brinco: x.brinco, nome: x.nome, sexo: x.sexo, categoria: x.categoria, raca: x.raca, nascimento: x.nascimento || null, origem: x.origem, mae_brinco: x.mae_brinco, pasto: x.pasto, custo_compra: x.custo_compra, obs: x.obs, deleted: false, updated_at: agora() };
    D.animais.push(a); marca("animais", a.id);
    if (peso > 0) { var e = mkEv(a.id, "pesagem", d.data_entrada && valida(d.data_entrada) ? d.data_entrada : hoje(), { peso_kg: peso }); D.eventos.push(e); marca("eventos", e.id); }
    tocou(); salvar(); return { animal: a };
  }
  function animalUpd(id, d) {
    if (!pode("editar")) return { erro: "Seu perfil não pode editar animais." }; var a = animal(id); if (!a) return { erro: "Animal não encontrado." };
    var x = dadosAnimal(d), er = checaAnimal(x, id); if (er) return { erro: er };
    a.brinco = x.brinco; a.nome = x.nome; a.sexo = x.sexo; a.categoria = x.categoria; a.raca = x.raca; a.nascimento = x.nascimento || null; a.origem = x.origem; a.mae_brinco = x.mae_brinco; a.pasto = x.pasto; a.custo_compra = x.custo_compra; a.obs = x.obs; a.updated_at = agora(); marca("animais", id); tocou(); salvar(); return { ok: true };
  }
  function animalDel(id) {
    if (!pode("editar")) return false; var a = animal(id); if (!a) return false; a.deleted = true; a.updated_at = agora(); marca("animais", id);
    D.eventos.forEach(function (e) { if (e.animal_id === id && !e.deleted) { e.deleted = true; e.updated_at = agora(); marca("eventos", e.id); } }); tocou(); salvar(); return true;
  }
  function mkEv(aid, tipo, data, c) {
    c = c || {};
    return { id: uuid(), propriedade_id: propId(), animal_id: aid, tipo: tipo, data: data, peso_kg: c.peso_kg || 0, produto: c.produto || "", dose: c.dose || "", carencia_dias: c.carencia_dias || 0, proximo: c.proximo || null, destino: c.destino || "", valor: c.valor || 0, responsavel: c.responsavel || "", obs: c.obs || "", deleted: false, updated_at: agora() };
  }
  function checaEv(a, d, ehLote) {
    var tipo = d.tipo; if (!TIPOS[tipo]) return "Escolha o tipo do registro.";
    if (tipo === "venda" && !pode("venda")) return "Só dono ou gerente registra venda.";
    if (!valida(d.data)) return "Escolha a data."; if (d.data > hoje()) return "A data não pode ser no futuro.";
    var c = { responsavel: String(d.responsavel || "").trim().slice(0, 40), obs: String(d.obs || "").trim().slice(0, 200) };
    if (tipo === "pesagem") { var p = num(d.peso_kg); if (!(p > 0 && p <= 2000)) return "Digite o peso em kg (até 2000)."; c.peso_kg = p; }
    if (tipo === "vacina" || tipo === "tratamento") {
      c.produto = String(d.produto || "").trim().slice(0, 60); if (!c.produto) return "Digite o nome do produto."; c.dose = String(d.dose || "").trim().slice(0, 30);
      var cd = String(d.carencia_dias == null ? "" : d.carencia_dias).trim(); c.carencia_dias = cd === "" ? 0 : Math.round(num(cd)); if (c.carencia_dias > 365) return "Carência de até 365 dias.";
      if (d.proximo) { if (!valida(d.proximo) || d.proximo < d.data) return "A data do reforço precisa ser depois da aplicação."; c.proximo = d.proximo; }
    }
    if (tipo === "movimentacao") { c.destino = String(d.destino || "").trim().slice(0, 40); if (!c.destino) return "Digite o pasto de destino."; }
    if (tipo === "venda") { c.destino = String(d.destino || "").trim().slice(0, 60); c.valor = r2(num(d.valor)); }
    if (a) {
      var p0 = pos(a.id); if (p0.status !== "ativo") return "O animal " + a.brinco + " já saiu do rebanho (" + (p0.status === "vendido" ? "vendido" : "morto") + ").";
      if (tipo === "venda" && p0.emCarencia && !d.forcar) return "Em carência até " + dataBr(p0.carenciaAte) + ". Não venda nem abata antes disso.";
      if (a.nascimento && d.data < a.nascimento) return "A data é anterior ao nascimento.";
    }
    return c;
  }
  function evAdd(d) {
    var a = animal(d.animal); if (!a || a.deleted) return { erro: "Escolha o animal." };
    var c = checaEv(a, d); if (typeof c === "string") return { erro: c };
    var e = mkEv(a.id, d.tipo, d.data, c); D.eventos.push(e); marca("eventos", e.id); tocou(); salvar(); return { evento: e };
  }
  function evLote(d) {
    if (["vacina", "tratamento", "movimentacao"].indexOf(d.tipo) < 0) return { erro: "Em lote só vale vacina, tratamento ou mudança de pasto." };
    var alvo = animais({ status: "ativo", pasto: d.pasto }); if (!alvo.length) return { erro: "Não há animais ativos nesse pasto." };
    var c = checaEv(null, d, true); if (typeof c === "string") return { erro: c }; var n = 0;
    alvo.forEach(function (a) { if (a.nascimento && d.data < a.nascimento) return; var e = mkEv(a.id, d.tipo, d.data, c); D.eventos.push(e); marca("eventos", e.id); n++; });
    tocou(); salvar(); return { n: n };
  }
  function evDel(id) { if (!pode("editar")) return false; var e = D.eventos.find(function (x) { return x.id === id; }); if (!e) return false; e.deleted = true; e.updated_at = agora(); marca("eventos", id); tocou(); salvar(); return true; }

  function planilha(L) { return "\ufeff" + L.map(function (r) { return r.map(function (c) { c = String(c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n"); }
  function csvRebanho() {
    var L = [["Brinco", "Nome", "Sexo", "Categoria", "Raça", "Nascimento", "Idade", "Origem", "Mãe", "Situação", "Pasto", "Último peso (kg)", "Data da pesagem", "GMD (kg/dia)", "Em carência até"]];
    animais().forEach(function (a) { var p = pos(a.id); L.push([a.brinco, a.nome, a.sexo, a.categoria, a.raca, dataBr(a.nascimento), idade(a.nascimento), a.origem === "comprado" ? "Comprado" : "Nascido na fazenda", a.mae_brinco, p.status, p.pasto, String(p.peso || "").replace(".", ","), dataBr(p.pesoData), p.gmd == null ? "" : String(p.gmd).replace(".", ","), dataBr(p.carenciaAte)]); });
    return planilha(L);
  }
  function csvEventos() {
    var L = [["Data", "Brinco", "Tipo", "Peso (kg)", "Produto", "Dose", "Carência (dias)", "Reforço em", "Destino", "Valor (R$)", "Responsável", "Observação"]];
    D.eventos.filter(function (e) { return !e.deleted && animal(e.animal_id) && !animal(e.animal_id).deleted; }).sort(ordem).forEach(function (e) { L.push([dataBr(e.data), animal(e.animal_id).brinco, TIPOS[e.tipo], e.peso_kg ? String(e.peso_kg).replace(".", ",") : "", e.produto, e.dose, e.carencia_dias || "", dataBr(e.proximo), e.destino, pode("venda") && e.valor ? String(e.valor).replace(".", ",") : "", e.responsavel, e.obs]); });
    return planilha(L);
  }

  /* ---------- nuvem ---------- */
  function ping(m) { estado.msg = m; if (Rebanho.onEstado) Rebanho.onEstado(); }
  function http(met, caminho, corpo, extra, semAuth) {
    var h = { "apikey": CFG.anon, "Content-Type": "application/json" };
    if (!semAuth && D.sess) h.Authorization = "Bearer " + D.sess.token;
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return fetch(CFG.url.replace(/\/$/, "") + caminho, { method: met, headers: h, body: corpo ? JSON.stringify(corpo) : undefined }).then(function (r) {
      return r.text().then(function (tx) { var j = null; try { j = tx ? JSON.parse(tx) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ("Erro " + r.status)); er.status = r.status; throw er; } return j; });
    });
  }
  function comRenovacao(f) {
    return f().catch(function (e) {
      if (e.status === 401 && D.sess && D.sess.refresh) return renovar().then(f);
      throw e;
    });
  }
  function renovar() {
    return http("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: D.sess.refresh }, null, true).then(function (j) { D.sess.token = j.access_token; D.sess.refresh = j.refresh_token || D.sess.refresh; salvar(); }).catch(function (e) { D.sess = null; salvar(); throw e; });
  }
  function carregarPerfil() {
    return http("GET", "/rest/v1/perfis?id=eq." + encodeURIComponent(D.sess.user.id) + "&select=nome,role,propriedade_id").then(function (l) {
      if (!l || !l[0]) throw new Error("Seu usuário ainda não está ligado a uma propriedade.");
      D.sess.perfil = l[0]; salvar();
      return http("GET", "/rest/v1/propriedades?id=eq." + l[0].propriedade_id + "&select=nome").then(function (p) { if (p && p[0]) { D.cfg.nome = p[0].nome; salvar(); } });
    });
  }
  function entrar(email, senha) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/token?grant_type=password", { email: email, password: senha }, null, true).then(function (j) {
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function criarConta(email, senha, nome) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/signup", { email: email, password: senha, data: { nome: nome || "" } }, null, true).then(function (j) {
      if (!j || !j.access_token) throw new Error("Conta criada. Confirme o e-mail e depois entre.");
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function sair() { D.sess = null; D.modo = ""; D.lastSync = ""; D.outbox = []; D.animais = []; D.eventos = []; tocou(); salvar(); }
  function pendentes() { return D.outbox.length; }

  function empurrar(tabela) {
    var ids = D.outbox.filter(function (o) { return o.t === tabela; }).map(function (o) { return o.id; });
    if (!ids.length) return Promise.resolve();
    var lista = D[tabela].filter(function (r) { return ids.indexOf(r.id) >= 0; });
    var feitos = [];
    function lote(i) {
      if (i >= lista.length) return Promise.resolve();
      var parte = lista.slice(i, i + 50);
      return comRenovacao(function () { return http("POST", "/rest/v1/" + tabela + "?on_conflict=id", parte.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== "updated_at") c[k] = r[k]; }); return c; }), { Prefer: "resolution=merge-duplicates,return=minimal" }); })
        .then(function () { parte.forEach(function (r) { feitos.push(r.id); }); return lote(i + 50); });
    }
    return lote(0).then(function () { D.outbox = D.outbox.filter(function (o) { return !(o.t === tabela && feitos.indexOf(o.id) >= 0); }); salvar(); });
  }
  function puxar(tabela) {
    var q = "/rest/v1/" + tabela + "?select=*&order=updated_at.asc&limit=1000" + (D.lastSync ? "&updated_at=gt." + encodeURIComponent(D.lastSync) : "");
    return comRenovacao(function () { return http("GET", q); }).then(function (linhas) {
      var maior = D.lastSync;
      (linhas || []).forEach(function (r) {
        if (r.updated_at > maior) maior = r.updated_at;
        if (D.outbox.some(function (o) { return o.t === tabela && o.id === r.id; })) return;
        if (tabela === "eventos") { r.peso_kg = Number(r.peso_kg); r.valor = Number(r.valor); r.carencia_dias = Number(r.carencia_dias); }
        if (tabela === "animais") r.custo_compra = Number(r.custo_compra);
        var i = D[tabela].findIndex(function (x) { return x.id === r.id; });
        if (i >= 0) D[tabela][i] = r; else D[tabela].push(r);
        tocou();
      });
      return { maior: maior, n: (linhas || []).length };
    });
  }
  function sincronizar() {
    if (!nuvemConfigurada() || !logado() || estado.rodando) return Promise.resolve(false);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { estado.sync = "offline"; ping("Sem internet. Os dados ficam salvos neste aparelho."); return Promise.resolve(false); }
    estado.rodando = true; estado.sync = "sincronizando"; ping("Sincronizando...");
    return empurrar("animais").then(function () { return empurrar("eventos"); })
      .then(function () { return puxar("animais"); }).then(function (a) { return puxar("eventos").then(function (b) { var m = a.maior > b.maior ? a.maior : b.maior; if (m > D.lastSync) D.lastSync = m; salvar(); }); })
      .then(function () { tocou(); estado.sync = "ok"; estado.rodando = false; ping("Sincronizado"); return true; })
      .catch(function (e) { estado.rodando = false; estado.sync = "erro"; ping(e.status === 401 ? "Sessão expirada. Entre de novo." : "Não sincronizou: " + e.message); return false; });
  }


  /* ---------- exemplos (só modo local) ---------- */
  function demo() {
    function dd(n) { return iso(Date.now() - n * DIA); } function fut(n) { return iso(Date.now() + n * DIA); }
    var P1 = "Pasto da Sede", P2 = "Pasto do Rio", P3 = "Invernada", rac = ["Nelore", "Nelore", "Angus x Nelore", "Brahman"];
    function A(b, sex, cat, nasc, pasto, peso, extra) { var r = animalAdd({ brinco: b, sexo: sex, categoria: cat, raca: rac[parseInt(b, 10) % 4], nascimento: nasc, pasto: pasto, origem: (extra && extra.comprado) ? "comprado" : "nascido", custo_compra: extra && extra.custo, peso: "", mae_brinco: (extra && extra.mae) || "" }); return r.animal; }
    function W(a, dias, kg) { evAdd({ animal: a.id, tipo: "pesagem", data: dd(dias), peso_kg: kg }); }
    var lista = [];
    for (var i = 1; i <= 8; i++) { var a = A(String(100 + i), "M", i < 4 ? "Garrote" : "Boi", dd(560 + i * 20), P2, 0, i > 5 ? { comprado: 1, custo: 2400 } : {}); lista.push(a); W(a, 120, 300 + i * 6); W(a, 60, 345 + i * 8); W(a, 6, 395 + i * 9 + (i === 4 ? -20 : 0)); }
    for (i = 1; i <= 7; i++) { a = A(String(200 + i), "F", "Vaca", dd(1500 + i * 40), P1, 0, {}); lista.push(a); W(a, 100, 420 + i * 5); W(a, 30, 440 + i * 4); }
    for (i = 1; i <= 5; i++) { a = A(String(300 + i), i % 2 ? "M" : "F", "Bezerro(a)", dd(110 + i * 9), P1, 0, { mae: String(200 + i) }); lista.push(a); W(a, 40, 95 + i * 4); W(a, 5, 128 + i * 5); }
    var por = function (b) { return porBrinco(b); };
    // vacinas: lotes inteiros
    evLote({ tipo: "vacina", data: dd(20), produto: "Aftosa", dose: "2 mL", carencia_dias: 0, proximo: fut(160), pasto: P2 });
    evLote({ tipo: "vacina", data: dd(200), produto: "Brucelose", pasto: P1, carencia_dias: 0, proximo: fut(12) });
    evAdd({ animal: por("203").id, tipo: "tratamento", data: dd(8), produto: "Ivermectina", dose: "5 mL", carencia_dias: 28, responsavel: "Marcos" });
    evAdd({ animal: por("104").id, tipo: "tratamento", data: dd(4), produto: "Antibiótico", dose: "10 mL", carencia_dias: 21, proximo: fut(5), responsavel: "Seu Jair", obs: "Pé inchado" });
    evAdd({ animal: por("301").id, tipo: "vacina", data: dd(30), produto: "Clostridioses", dose: "5 mL", proximo: fut(9) });
    evAdd({ animal: por("102").id, tipo: "movimentacao", data: dd(10), destino: P3 });
    evAdd({ animal: por("103").id, tipo: "movimentacao", data: dd(10), destino: P3 });
    evAdd({ animal: por("101").id, tipo: "venda", data: dd(3), destino: "Frigorífico Vale", valor: 5200 });
    evAdd({ animal: por("207").id, tipo: "morte", data: dd(12), obs: "Picada de cobra" });
    D.cfg.nome = D.cfg.nome || "Fazenda Santa Luzia"; salvar();
  }
  function limparTudo() { D = novo(); tocou(); salvar(); }

  return { CATS: CATS, TIPOS: TIPOS, ROLES: ROLES, AV_REFORCO: AV_REFORCO, AV_PESO: AV_PESO, esc: esc, hoje: hoje, valida: valida, dataBr: dataBr, num: num, rs: rs, fmt: fmt, mais: mais, dias: dias, idade: idade,
    D: function () { return D; }, salvar: salvar, estado: estado, perfil: perfil, role: role, pode: pode, nuvemConfigurada: nuvemConfigurada, logado: logado, modo: modo, setModo: setModo,
    animais: animais, animal: animal, porBrinco: porBrinco, pos: pos, pastos: pastos, produtos: produtos, alertas: alertas, resumo: resumo,
    animalAdd: animalAdd, animalUpd: animalUpd, animalDel: animalDel, evAdd: evAdd, evLote: evLote, evDel: evDel, csvRebanho: csvRebanho, csvEventos: csvEventos,
    entrar: entrar, criarConta: criarConta, sair: sair, sincronizar: sincronizar, pendentes: pendentes, demo: demo, limparTudo: limparTudo, onEstado: null,
    exportar: function () { return JSON.stringify({ cfg: D.cfg, animais: D.animais, eventos: D.eventos }); },
    importar: function (t) { var x = JSON.parse(t); if (!x || !Array.isArray(x.animais) || !Array.isArray(x.eventos)) throw new Error("arquivo inválido"); D.animais = x.animais; D.eventos = x.eventos; D.cfg = x.cfg || D.cfg; D.outbox = []; D.animais.forEach(function (r) { marca("animais", r.id); }); D.eventos.forEach(function (r) { marca("eventos", r.id); }); tocou(); salvar(); } };
})();
