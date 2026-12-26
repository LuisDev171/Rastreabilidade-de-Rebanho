"""Servidor de teste que imita o Supabase (GoTrue + PostgREST) com as mesmas regras do schema.sql.
Serve só para testar o cliente. NÃO é o Supabase de verdade."""
import json, sys, time, uuid, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime, timezone

PROP = "11111111-1111-1111-1111-111111111111"
USERS = {  # email -> dados
 "dono@fazenda.com":  {"id": "aaaaaaaa-0000-0000-0000-000000000001", "senha": "senha123", "role": "dono",  "nome": "Dona Maria"},
 "campo@fazenda.com": {"id": "aaaaaaaa-0000-0000-0000-000000000002", "senha": "senha123", "role": "campo", "nome": "Marcos"},
}
DB = {"animais": {}, "eventos": {}}
SESS = {}      # token -> user
REFRESH = {}   # refresh -> email
EXPIRAR = set()
LOCK = threading.Lock()
LOG = []

def agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f+00:00")

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Headers", "*"); self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
    def _json(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self._cors(); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self): self.send_response(204); self._cors(); self.end_headers()
    def body(self):
        n = int(self.headers.get("Content-Length") or 0); raw = self.rfile.read(n) if n else b""
        return json.loads(raw) if raw else None
    def user(self):
        a = self.headers.get("Authorization", "")
        if not a.startswith("Bearer "): return None
        t = a[7:]
        e = SESS.get(t)
        if not e: return None
        if e in EXPIRAR: return None
        return e
    def novo_token(self, email):
        t = "tok-" + uuid.uuid4().hex; r = "ref-" + uuid.uuid4().hex; SESS[t] = email; REFRESH[r] = email; return t, r
    def do_GET(self): self.rota("GET")
    def do_POST(self): self.rota("POST")
    def rota(self, met):
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query, keep_blank_values=True); p = u.path
        with LOCK:
            LOG.append((met, p, self.headers.get("Authorization", "")[:12]))
            if p == "/__expire": EXPIRAR.add(q["email"][0]); return self._json(200, {})
            if p == "/__reset": DB["animais"].clear(); DB["eventos"].clear(); EXPIRAR.clear(); return self._json(200, {})
            if p == "/__dump": return self._json(200, {"db": DB, "log": LOG})
            if p == "/auth/v1/token":
                b = self.body(); g = q.get("grant_type", [""])[0]
                if g == "password":
                    us = USERS.get(b.get("email"))
                    if not us or us["senha"] != b.get("password"): return self._json(400, {"error": "invalid_grant", "error_description": "Invalid login credentials"})
                    EXPIRAR.discard(b["email"]); t, r = self.novo_token(b["email"])
                    return self._json(200, {"access_token": t, "refresh_token": r, "user": {"id": us["id"], "email": b["email"]}})
                if g == "refresh_token":
                    e = REFRESH.get(b.get("refresh_token"))
                    if not e: return self._json(400, {"error": "invalid_grant", "error_description": "Invalid Refresh Token"})
                    EXPIRAR.discard(e); t, r = self.novo_token(e); return self._json(200, {"access_token": t, "refresh_token": r})
            e = self.user()
            if not e: return self._json(401, {"message": "JWT expired"})
            us = USERS[e]
            if p == "/rest/v1/perfis" and met == "GET":
                return self._json(200, [{"nome": us["nome"], "role": us["role"], "propriedade_id": PROP}])
            if p == "/rest/v1/propriedades" and met == "GET":
                return self._json(200, [{"nome": "Fazenda Santa Luzia"}])
            m = p.replace("/rest/v1/", "")
            if m in DB:
                tab = DB[m]
                if met == "GET":
                    gt = q.get("updated_at", [""])[0]; gt = gt[3:] if gt.startswith("gt.") else ""
                    rows = [r for r in tab.values() if r["propriedade_id"] == PROP and (not gt or r["updated_at"] > gt)]
                    rows.sort(key=lambda r: r["updated_at"]); lim = int(q.get("limit", ["1000"])[0])
                    return self._json(200, rows[:lim])
                if met == "POST":
                    for r in self.body():
                        ex = tab.get(r["id"])
                        if r.get("propriedade_id") != PROP: return self._json(403, {"message": "new row violates row-level security policy"})
                        if m == "animais" and us["role"] == "campo" and (ex or r.get("custo_compra")): return self._json(403, {"message": "new row violates row-level security policy for table \"animais\""})
                        if m == "eventos" and us["role"] == "campo" and (ex or r.get("tipo") == "venda" or r.get("valor")): return self._json(403, {"message": "new row violates row-level security policy for table \"eventos\""})
                        nr = dict(ex or {}); nr.update(r); nr["updated_at"] = agora(); tab[r["id"]] = nr
                    self.send_response(201); self._cors(); self.send_header("Content-Length", "0"); self.end_headers(); return
            self._json(404, {"message": "not found"})

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
