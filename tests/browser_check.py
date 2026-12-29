"""Offline responsive smoke test of the actual static site using Chrome."""
import functools, html, http.server, json, re, shutil, subprocess, tempfile, threading
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
WIDTHS=[320,360,390,412,768,1024,1366]
HARNESS='''<!doctype html><meta charset="utf-8"><pre id="results">pending</pre><script>
const results=[];
async function test(f,w){try{
 const d=f.contentDocument,win=f.contentWindow;
 await Promise.all([...d.images].map(i=>{i.loading="eager";return i.decode().catch(()=>{})}));
 const projects=[...d.querySelectorAll('.project')],all=d.querySelector('[data-filter="all"]'),ai=d.querySelector('[data-filter="ai"]');
 ai.click();const aiCount=projects.filter(p=>!p.hidden).length;
 const aiOk=aiCount>0&&aiCount<projects.length&&ai.getAttribute('aria-pressed')==='true';
 all.click();const allOk=projects.every(p=>!p.hidden)&&all.getAttribute('aria-pressed')==='true';
 const menu=d.querySelector('.menu-toggle');let navOk=true;
 if(win.getComputedStyle(menu).display!=='none'){menu.click();navOk=menu.getAttribute('aria-expanded')==='true';d.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));navOk=navOk&&menu.getAttribute('aria-expanded')==='false'}
 const m={width:w,images:[...d.images].every(i=>i.complete&&i.naturalWidth>0),overflow:d.documentElement.scrollWidth>win.innerWidth+1,projects:projects.length,filters:aiOk&&allOk,nav:navOk};
 m.pass=m.images&&!m.overflow&&m.projects===7&&m.filters&&m.nav;results.push(m);
 }catch(e){results.push({width:w,pass:false,error:String(e)})}document.querySelector('#results').textContent=JSON.stringify(results)}
 for(const w of [Number(new URLSearchParams(location.search).get("width"))]){const f=document.createElement('iframe');f.width=w;f.height=1000;f.onload=()=>test(f,w);f.src='index.html';document.body.appendChild(f)}
 </script>'''
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
def main():
    chrome=next((shutil.which(n) for n in ("google-chrome","google-chrome-stable","chromium") if shutil.which(n)),None)
    if not chrome:raise RuntimeError("Chrome is unavailable")
    with tempfile.TemporaryDirectory() as t:
        path=Path(t)
        for name in ("index.html","styles.css","script.js","assets","cv","data"):(path/name).symlink_to(ROOT/name,target_is_directory=(ROOT/name).is_dir())
        (path/"harness.html").write_text(HARNESS)
        with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=t)) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            results=[]
            try:
              for width in WIDTHS:
                out=subprocess.run([chrome,"--headless","--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-first-run","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost","--virtual-time-budget=20000","--dump-dom",f"http://127.0.0.1:{server.server_port}/harness.html?width={width}"],capture_output=True,text=True,timeout=75,check=True).stdout
                m=re.search(r'<pre id="results">(.*?)</pre>',out,re.S)
                if not m:raise RuntimeError(f"No browser QA results at {width}px")
                results.extend(json.loads(html.unescape(m.group(1))))
            finally:server.shutdown()
    for row in sorted(results,key=lambda r:r["width"]):print(json.dumps(row))
    if sorted(r["width"] for r in results)!=WIDTHS or not all(r["pass"] for r in results):raise RuntimeError("Responsive verification failed")
    print("All seven offline viewport checks passed.")
if __name__=="__main__":main()
