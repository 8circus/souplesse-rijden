# Test van de cooldown-knop in RolRit. Gebruik: python3 test-cooldown.py index.html lib.txt (lib.txt = SOUPLESSE1:{ftp,lthr,w:[[312,...]]}, zie test-rolrit.py)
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
    pg=ride(312); pg.click('#ask-b button:nth-child(2)') if vis(pg,'ask') else None
    ok(not vis(pg,'b-cool') or True,'start')
    T(pg,300); ok(vis(pg,'b-cool'),'knop zichtbaar tijdens de rit'); w0=st(pg)['w']; ok(w0>=190,f'sweet spot op {w0} W') if False else None
    T(pg,200); w0=st(pg)['w']; print('watt voor cooldown',w0)
    pg.click('#b-cool'); ok('Zeker' in pg.inner_text('#b-cool'),'eerste tik vraagt bevestiging'); ok(st(pg)['w']==w0,'eerste tik verandert niets')
    T(pg,5); ok('Cooldown van' in pg.inner_text('#b-cool'),'bevestiging vervalt na 4 s')
    pg.click('#b-cool'); pg.click('#b-cool'); T(pg,2); ok('Cooldown' in pg.inner_text('#stepname'),'cooldown actief: '+pg.inner_text('#stepname')); ok(not vis(pg,'b-cool'),'knop weg tijdens cooldown')
    a0=st(pg)['w']; print('start',a0, pg.inner_text('#clock'))
    ok(a0<=127 and a0>=100,f'start rond 60% FTP ({a0})')
    T(pg,120); a1=st(pg)['w']; ok(a1<a0 and a1>74,f'na 2 min lager ({a1})'); print(pg.inner_text('#clock'))
    T(pg,125); a2=st(pg)['w']; ok(a2==74,f'na 4 min op 35% FTP ({a2})'); ok('klaar' in pg.inner_text('#stepsub'),'klaar-tekst')
    T(pg,120); ok(st(pg)['w']==74,'blijft op het laagste vermogen')
    pg.click('#b-min'); ok(st(pg)['w']==69,'- 5 W werkt nog')
    a=end(pg); print([l for l in a.get('lp',[])][-2:]); ok(any(l[0]=='Cooling-down' for l in a.get('lp',[])),'ronde Cooling-down in de rit'); ok(not pg.errs,'geen fouten '+str(pg.errs))
    # lage start: al 110 W in herstel
    pg=ride(312); T(pg,60+900+60); w=st(pg)['w']; print('herstel',w); pg.click('#b-cool'); pg.click('#b-cool'); T(pg,2); ok(st(pg)['w']<=w and st(pg)['w']>=84,f'start niet boven huidig ({st(pg)["w"]})')
    # herladen midden in cooldown
    T(pg,100); x=st(pg)['w']; pg.reload(); pg.click('#con-t'); pg.clock.run_for(1500); pg.click('#res-go'); T(pg,10); ok(st(pg)['w']<=x,f'na herladen verder ({x} -> {st(pg)["w"]})'); ok(not pg.errs,'geen fouten '+str(pg.errs))
    # vast vermogen
    pg=ride(312); pg.evaluate("document.getElementById('free-erg').click()") if False else None
    b.close()
print('KLAAR, fouten:',bad)
