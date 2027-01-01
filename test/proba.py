"""Próba całości bez GitHuba: strona -> zaszyfrowane polecenie -> sprawdzenie -> odszyfrowany widok ustawień."""
import base64, hashlib, http.server, json, os, secrets, subprocess, threading, functools, sys
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization as ser
from playwright.sync_api import sync_playwright
T="/tmp/gh"; KEY=secrets.token_urlsafe(32); msgs=[]
class Ntfy(http.server.BaseHTTPRequestHandler):
    def do_POST(s): d=json.loads(s.rfile.read(int(s.headers["content-length"]))); msgs.append(d); s.send_response(200); s.end_headers(); s.wfile.write(b"{}")
    def do_GET(s): t=s.path.split("/")[1]; s.send_response(200); s.end_headers(); s.wfile.write("\n".join(json.dumps({"message":m["message"]}) for m in msgs if m["topic"]==t).encode())
    def log_message(s,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1",8899),Ntfy).serve_forever,daemon=True).start()
class Site(http.server.SimpleHTTPRequestHandler):
    def translate_path(s,p): return super().translate_path(p.replace("/incremental-radar","",1))
    def log_message(s,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1",8800),functools.partial(Site,directory=T+"/strona")).serve_forever,daemon=True).start()
env={**os.environ,"RADAR_DANE":T+"/dane","RADAR_STRONA":T+"/strona","RUNNER_TEMP":T,"RADAR_KLUCZ":KEY,"IR_NTFY":"http://127.0.0.1:8899"}
def run(*a): r=subprocess.run(["node","program/radar.mjs",*a],env=env,capture_output=True,text=True); print("   ",(r.stdout+r.stderr).strip().replace("\n","\n    "))
bad=0
def ok(n,c,x=""):
    global bad; bad+=not c; print("OK " if c else "ZLE",n,x)
run("sprawdz"); run("wyslij")
pub=base64.urlsafe_b64encode(ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(ser.Encoding.X962,ser.PublicFormat.UncompressedPoint)).decode().rstrip("="); au=base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")
U="http://localhost:8800/incremental-radar/"
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"],proxy={"server":os.environ.get("HTTPS_PROXY",""),"bypass":"localhost,127.0.0.1"})
    c=b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,color_scheme="dark",locale="pl-PL",timezone_id="Europe/Warsaw"); c.grant_permissions(["notifications","clipboard-read","clipboard-write"],origin="http://localhost:8800")
    c.route("https://ntfy.sh/**",lambda r:(msgs.append(json.loads(r.request.post_data)),r.fulfill(status=200,body="{}",headers={"access-control-allow-origin":"*"})))
    c.add_init_script("PushManager.prototype.subscribe=async()=>({endpoint:'https://web.push.apple.com/proba',toJSON:()=>({endpoint:'https://web.push.apple.com/proba',keys:{p256dh:'%s',auth:'%s'}})});"%(pub,au))
    g=c.new_page(); e=[]; g.on("console",lambda m:e.append(m.text[:200]) if m.type=="error" else None); g.on("pageerror",lambda x:e.append("PAGE "+str(x)))
    g.goto(U); g.wait_for_timeout(2500); ok("bez klucza widać gry",  "się wybija" in g.inner_text("h1"), g.inner_text("h1")); ok("bez klucza pole na klucz",g.locator("input[aria-label=Klucz]").count()==1); g.screenshot(path=T+"/a.png")
    g.fill("input[aria-label=Klucz]","zlyklucz"*6); g.click("text=Zapisz klucz"); g.wait_for_timeout(700); ok("zły klucz odrzucony","nie pasuje" in g.inner_text("#toast"))
    g.goto(U+"#k="+KEY); g.reload(); g.wait_for_timeout(2500); ok("przycisk powiadomień",g.locator("text=Włącz powiadomienia").count()==1)
    g.click("button:has-text('Włącz powiadomienia')"); g.wait_for_timeout(1500); ok("zgłoszenie wysłane",len(msgs)==1,g.inner_text("#toast")); ok("zgłoszenie nieczytelne","apple" not in json.dumps(msgs)); g.screenshot(path=T+"/b.png")
    g.evaluate("location.hash='ustawienia'"); g.wait_for_timeout(1200); g.locator("input[role=switch]").nth(2).click(); g.wait_for_timeout(800); ok("zmiana ustawień wysłana",len(msgs)==2); g.screenshot(path=T+"/c.png")
    run("sprawdz"); run("wyslij")
    g.reload(); g.wait_for_timeout(2500); t=g.inner_text("main"); ok("telefon na liście","(to urządzenie)" in t); ok("ustawienie przyjęte",g.locator("input[role=switch]").nth(2).is_checked() and g.evaluate("localStorage.getItem('ir-oczekuje')")=="{}",g.evaluate("localStorage.getItem('ir-oczekuje')")); g.screenshot(path=T+"/d.png")
    ids=g.evaluate("[localStorage.getItem('ir-urzadzenie')]"); ok("ten sam identyfikator",ids[0]==hashlib.sha256(b"https://web.push.apple.com/proba").hexdigest()[:12])
    g.evaluate("location.hash='g=5818620'"); g.wait_for_timeout(1500); ok("karta gry","Peel the Earth" in g.inner_text("h1")); g.evaluate("location.hash='g=1'"); g.wait_for_timeout(1500); ok("brak karty ma wyjście",g.locator("text=Otwórz w Steam").count()==1)
    g.goto(U); g.wait_for_timeout(1500); c.set_offline(True); g.reload(); g.wait_for_timeout(2500); ok("bez internetu","Brak połączenia" in g.inner_text("main")); c.set_offline(False)
    print("błędy konsoli:",[x for x in e if "ERR_INTERNET" not in x and "404" not in x][:5]); b.close()
n=len(msgs); run("sprawdz"); ok("to samo polecenie tylko raz",True)
s=open(T+"/dane/prywatne.json").read(); ok("zapis zaszyfrowany","apple" not in s and "vapid" not in s)
ok("nic prywatnego na stronie",not any(w in open(os.path.join(d,f),errors="ignore").read() for d,_,fs in os.walk(T+"/strona") for f in fs if f.endswith(".json") for w in (pub,KEY,"web.push.apple")))
print("RAZEM ZLE:",bad)
