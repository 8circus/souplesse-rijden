# Test van RolRit met een nagebootste KICKR en hartslagband. Gebruik: python3 test-rolrit.py index.html trainingen.json
import sys,json
from playwright.sync_api import sync_playwright
html=open(sys.argv[1]).read(); lib=open(sys.argv[2]).read(); bad=0
MOCK='''(()=>{const S=window.__s={w:0,p:0,hr:120,base:null,cad:90,fix:null};const enc=a=>new DataView(new Uint8Array(a).buffer);
const ch=()=>{const L=[];return{L,addEventListener:(e,f)=>L.push(f),startNotifications:async()=>{},emit:v=>L.forEach(f=>f({target:{value:v}}))}};
const ibd=ch(),cp=ch(),hrm=ch();cp.writeValueWithResponse=async d=>{if(d[0]===5)S.w=d[1]|d[2]<<8;};
const mk=(m)=>{const d={name:'nep',addEventListener:()=>{},gatt:{connect:async()=>({getPrimaryService:async()=>({getCharacteristic:async c=>m[c.slice(4,8)]})}),disconnect(){}}};return d};
const K=mk({'2ad9':cp,'2ad2':ibd}),H=mk({'2a37':hrm});
Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async o=>JSON.stringify(o).includes('180d')?H:K}});
setInterval(()=>{S.p+=(S.w-S.p)*.6;const p=Math.round(S.p),c=S.cad*2,s=3000;ibd.emit(enc([0x44,0,s&255,s>>8,c&255,c>>8,p&255,p>>8]));
const goal=S.fix!=null?S.fix:60+S.gain*p;S.hr+=(goal-S.hr)/20;hrm.emit(enc([0,Math.round(S.hr)]));},1000);S.gain=.5;})()'''
def ok(c,t):
    global bad; print('ok  ' if c else 'FOUT',t); bad+=0 if c else 1
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    def ride(code,w=390):
        cx=b.new_context(viewport={'width':w,'height':844}); pg=cx.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        pg.route('**/*',lambda r:r.fulfill(body=html,content_type='text/html') if r.request.url=='https://t.test/' else r.abort())
        pg.clock.install(); pg.add_init_script(MOCK); pg.goto('https://t.test/'); pg.evaluate("t=>localStorage.setItem('rijden.lib',JSON.stringify(R.parseLib(t)))",lib); pg.reload()
        pg.click('#con-t'); pg.clock.run_for(1500); pg.click('#con-h'); pg.clock.run_for(1500); pg.evaluate("document.getElementById('more').open=true")
        pg.locator('#wl2 button',has_text=str(code)+' ').first.click(); pg.clock.run_for(1000); return pg
    def T(pg,s):
        while s>0: pg.clock.run_for(min(s,60)*1000); s-=60
    st=lambda pg:pg.evaluate("window.__s")
    vis=lambda pg,i:pg.evaluate("i=>!document.getElementById(i).hidden",i)
    end=lambda pg:(pg.click('#b-stop'),pg.click('#stop-yes'),pg.clock.run_for(500),pg.evaluate("R.act(JSON.parse(localStorage.getItem('rijden.old'))[0])"))[-1]
    # 1. gewoon, lage hartslag: vraag na blok 1, ja, 5 W erbij in blok 2
    pg=ride(311); ok(vis(pg,'ask') and 'Hoe voel' in pg.inner_text('#ask'),'vraag dagvorm bij de start'); pg.screenshot(path='rolrit-vorm.png')
    pg.click('#ask-b button:nth-child(2)'); ok(not vis(pg,'ask'),'vraag weg na antwoord')
    pg.evaluate("window.__s.gain=.5"); T(pg,700); plan=st(pg)['w']; T(pg,730); ok(vis(pg,'ask') and '5 W erbij' in pg.inner_text('#ask'),'vraag iets meer na blok 1'); pg.screenshot(path='rolrit-meer.png')
    pg.click('#ask-b button:nth-child(1)'); T(pg,250); ok(st(pg)['w']==plan+5,f'blok 2 op plan +5 ({plan} -> {st(pg)["w"]})'); T(pg,960); ok(not vis(pg,'ask'),'niet opnieuw gevraagd'); ok(st(pg)['w']==plan+5,'blok 3 ook +5')
    a=end(pg); ok(a.get('vorm')==2 and a.get('up')==5,'vorm en up in de rit'); ok(not pg.errs,'geen fouten '+str(pg.errs))
    # 2. moe: 6% lichter, geen vraag
    pg=ride(311); pg.click('#ask-b button:nth-child(1)'); T(pg,700); ok(st(pg)['w']==round(plan*.94),f'moe: {st(pg)["w"]} W in plaats van {plan}'); T(pg,730); ok(not vis(pg,'ask'),'moe: geen vraag om meer'); a=end(pg); ok(a['vorm']==1 and 'up' not in a,'moe bewaard')
    # 3. geen antwoord: plan, vraag verdwijnt bij het eerste zware blok; hoge hartslag: geen vraag, rem werkt
    pg=ride(311); pg.evaluate("window.__s.gain=.62"); T(pg,700); ok(not vis(pg,'ask') and st(pg)['w']==plan,'geen antwoord = plan'); T(pg,730); ok(not vis(pg,'ask'),'hoge hartslag: geen vraag'); a=end(pg); ok('vorm' not in a,'geen vorm bewaard')
    pg=ride(311); pg.evaluate("window.__s.fix=180"); T(pg,1300); ok(st(pg)['w']<plan,'rem greep in'); T(pg,130); ok(not vis(pg,'ask'),'na de rem geen vraag')
    # 4. ja, daarna greep de rem in: blok 3 terug op plan
    pg=ride(311); pg.click('#ask-b button:nth-child(3)'); T(pg,1430); pg.click('#ask-b button:nth-child(1)'); pg.evaluate("window.__s.fix=180"); T(pg,900); T(pg,50); pg.evaluate("window.__s.fix=140"); T(pg,260); ok(st(pg)['w']==plan,f'blok 3 terug op plan ({st(pg)["w"]})')
    # 5. vraag genegeerd: blok 2 op plan
    pg=ride(311); T(pg,1430); ok(vis(pg,'ask'),'vraag ook zonder dagvorm'); T(pg,250); ok(not vis(pg,'ask') and st(pg)['w']==plan,'geen antwoord op iets meer = plan')
    # 6. zone 2, geen vragen; test, moe verandert niets
    pg=ride(101); ok(not vis(pg,'ask'),'101: geen vraag'); T(pg,1500); ok(not vis(pg,'ask'),'101: nooit iets meer')
    pg=ride(902); w0=None; T(pg,700); w0=st(pg)['w']; pg=ride(902); pg.click('#ask-b button:nth-child(1)'); ok('andere dag' in pg.inner_text('#msg'),'test: advies andere dag'); T(pg,700); ok(st(pg)['w']==w0,'test blijft ongewijzigd')
    # 7. over-under: moe lichter, geen vraag; smal scherm; herladen midden in de rit
    pg=ride(401,320); ok(pg.evaluate("document.documentElement.scrollWidth-innerWidth")<=0,'320 px past'); T(pg,2400); ok(not vis(pg,'ask'),'401: geen iets meer')
    pg=ride(311); pg.click('#ask-b button:nth-child(1)'); T(pg,300); pg.reload(); pg.click('#con-t'); pg.clock.run_for(1500); pg.click('#res-go'); T(pg,420); ok(st(pg)['w']==round(plan*.94),f'moe blijft na herladen ({st(pg)["w"]})'); ok(not pg.errs,'geen fouten '+str(pg.errs))
    b.close()
print('KLAAR, fouten:',bad)
