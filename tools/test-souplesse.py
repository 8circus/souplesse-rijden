# Test van Souplesse met beide profielen, 390 en 320 px. Gebruik: python3 test-souplesse.py index.html docs.json (docs.json = {"app/state": {...}, "charlie/state": {...}, "app/reeks-...": {...}}). Schrijft jeroen.png en charlie.png.
import sys,json,re
from playwright.sync_api import sync_playwright
html=open(sys.argv[1]).read(); docs=json.load(open(sys.argv[2]))
MOCK='''(()=>{const D=window.__docs=%s;const L={};const c=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));window.__writes=[];
const snap=p=>({exists:D[p]!=null,data:()=>c(D[p]),version:1,id:p});
const db={doc:p=>({get:async()=>snap(p),set:async(d,o)=>{D[p]=o&&o.merge?Object.assign({},D[p],c(d)):c(d);window.__writes.push(p);},update:async d=>{D[p]=Object.assign({},D[p],c(d));window.__writes.push(p);},delete:async()=>{delete D[p];window.__writes.push('DEL '+p);},onSnapshot:(cb)=>{setTimeout(()=>cb(snap(p)),0);return()=>{}}}),
collection:n=>({get:async()=>({docs:Object.keys(D).filter(k=>k.startsWith(n+'/')).map(snap)})})};
window.claude={use:async n=>n==='db'?db:n==='user'?{isOwner:async()=>%s,id:async()=>'u'}:n==='downloads'?{save:async()=>{}}:null};})()'''
bad=0
def fail(*a):
    global bad; bad+=1; print('FOUT',*a)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for who,own in (('jeroen','true'),('charlie','false')):
      for w,dark in ((390,'light'),(320,'dark')):
        cx=b.new_context(viewport={'width':w,'height':844},color_scheme=dark,has_touch=True,timezone_id='Europe/Brussels')
        pg=cx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)[:300])); pg.on('console',lambda m:errs.append(m.text[:300]) if m.type=='error' and 'ERR_FAILED' not in m.text and 'net::' not in m.text else None)
        pg.route('**/*',lambda r:r.fulfill(body=html,content_type='text/html') if r.request.url=='https://t.test/' else r.abort())
        pg.add_init_script(MOCK%(json.dumps(docs),own)); pg.goto('https://t.test/'); pg.wait_for_timeout(2500)
        gos=pg.evaluate("[...new Set([...document.querySelectorAll('[data-go],[data-nav]')].filter(e=>!e.closest('.modoff')).map(e=>e.dataset.go||e.dataset.nav))]")
        seen=[]
        for g in gos:
            pg.evaluate("g=>{const e=[...document.querySelectorAll('[data-go=\"'+g+'\"],[data-nav=\"'+g+'\"]')].find(e=>!e.closest('.modoff'));e&&e.click()}",g); pg.wait_for_timeout(120)
            pg.evaluate("document.querySelectorAll('.screen:not([hidden]) details').forEach(d=>d.open=true)"); pg.wait_for_timeout(60)
            r=pg.evaluate("()=>{const v=[...document.querySelectorAll('.screen')].filter(x=>!x.hidden);return{n:v.map(x=>x.id),t:v.map(x=>x.innerText).join(' '),o:document.documentElement.scrollWidth-innerWidth,h:v.map(x=>x.scrollHeight)[0]}}")
            seen.append((g,r['h']))
            if len(r['n'])!=1: fail(who,w,g,'schermen',r['n'])
            if r['o']>1: fail(who,w,g,'te breed',r['o'])
            for m in re.findall(r'.{0,30}\b(?:NaN|undefined|Infinity|\[object)\b.{0,20}',r['t']): fail(who,w,g,m)
            if who=='charlie':
                for m in set(re.findall(r'.{0,40}\b(?:Edge|KICKR|FTP|Omloop|RolRit|Rijden\b(?= op)|Jeroen|TSS)\b.{0,30}',r['t'])): fail('charlie ziet',g,'|',m)
        wr=pg.evaluate("window.__writes"); other='charlie/' if who=='jeroen' else 'app/'
        if any(x.replace('DEL ','').startswith(other) for x in wr): fail(who,'schrijft in',other,wr)
        for e in errs: fail(who,w,'console',e)
        print(who,w,dark,len(gos),'schermen; geschreven',sorted(set(wr)))
        if w==390:
            print('  hoogtes',seen)
            pg.evaluate("document.querySelector('[data-nav=\"home\"]').click()"); pg.wait_for_timeout(1500); pg.evaluate("document.querySelectorAll('.screen:not([hidden]) details').forEach(d=>d.open=false)")
            pg.set_viewport_size({'width':390,'height':3000}); pg.wait_for_timeout(1500); pg.screenshot(path=f'{who}.png'); 
            print('  HOME',pg.evaluate("document.querySelector('.screen:not([hidden])').innerText")[:2600])
        cx.close()
    b.close()
print('KLAAR, fouten:',bad)
