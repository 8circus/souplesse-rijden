# Test van de cockpit, bladen, terug, lopen en jouw jaar (v27). Gebruik: python3 test-cockpit.py index.html docs.json [map voor beelden]. Zelfde docs.json als test-souplesse.py.
import sys,json,re,os
from playwright.sync_api import sync_playwright
MOCK=re.search(r"MOCK='''(.*?)'''",open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'test-souplesse.py')).read(),re.S).group(1)
html=open(sys.argv[1]).read(); docs=json.load(open(sys.argv[2])); out=sys.argv[3] if len(sys.argv)>3 else None; bad=0
def ok(n,c):
    global bad
    if not c: bad+=1
    print('ok  ' if c else 'FOUT',n)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    cx=b.new_context(viewport={'width':390,'height':844},has_touch=True,timezone_id='Europe/Brussels'); pg=cx.new_page(); er=[]
    pg.on('pageerror',lambda e:er.append(str(e)[:300]))
    pg.route('**/*',lambda r:r.fulfill(body=html,content_type='text/html') if r.request.url=='https://t.test/' else r.abort())
    pg.add_init_script(MOCK%(json.dumps(docs),'true')); pg.goto('https://t.test/'); pg.wait_for_timeout(2300)
    J=pg.evaluate; cdp=cx.new_cdp_session(pg); closed=lambda:J("document.querySelector('#sheet').hidden"); h=lambda:J("location.hash")
    def veeg(x,y,dx,dy):
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
        for k in range(1,9): cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+dx*k/8,'y':y+dy*k/8}]}); pg.wait_for_timeout(15)
        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]}); pg.wait_for_timeout(400)
    if out: pg.screenshot(path=out+'/cockpit.png')
    for n,s in (('in je vel','#ck-now'),('volgende rit','#ck-next'),('conditie','#ck-tiles button:nth-child(1)'),('vooruitblik','#ck-tiles button:nth-child(2)'),('doel','#ck-tiles button:nth-child(5)')):
        pg.click(s); pg.wait_for_timeout(400); o=not closed()
        if out: pg.screenshot(path=out+'/blad-'+n.replace(' ','-')+'.png')
        pg.click('#sheet-c'); pg.wait_for_timeout(400); ok('blad '+n+' open en dicht',o and closed() and J("document.querySelector('#sheet-b').children.length")==0)
    pg.click('#ck-now'); pg.wait_for_timeout(400); bx=pg.locator('#sheet-h').bounding_box(); veeg(bx['x']+120,bx['y']+15,0,220); ok('blad dicht door naar beneden te vegen',closed())
    pg.click('#ck-now'); pg.wait_for_timeout(300); pg.click('#sheet-go'); pg.wait_for_timeout(300); ok('blad naar volledig scherm',closed() and h()=='#gezondheid'); veeg(60,400,200,0); ok('terug door naar rechts te vegen',h()=='#home')
    pg.evaluate("window.scrollTo(0,500)"); pg.wait_for_timeout(100); J("document.querySelector('#last-go').click()"); pg.wait_for_timeout(300); pg.click('#backpill'); pg.wait_for_timeout(600); ok('terug op dezelfde plaats',abs(J("scrollY")-500)<5)
    for t,s in ((3,'lopen'),(4,'kracht'),(6,'jaar')):
        J("i=>document.querySelector('#ck-tiles button:nth-child('+i+')').click()",t); pg.wait_for_timeout(300); a=h()=='#'+s
        if out: pg.screenshot(path=out+'/'+s+'.png',full_page=True)
        pg.click('#backpill'); pg.wait_for_timeout(200); ok('tegel '+s+' en terug',a and h()=='#home')
    if J("document.querySelectorAll('#ln-l .runr').length"):
        J("document.querySelector('#ck-tiles button:nth-child(3)').click()"); J("document.querySelector('#ln-l .runr').click()"); pg.wait_for_timeout(500); J("document.querySelector('#lo-rpe button:nth-child(4)').click()"); pg.wait_for_timeout(1500)
        ok('RPE van een loop bewaard',J("window.__docs['app/state'].rides.some(r=>r.kind==='loop'&&r.rpe===4)"))
    ok('geen fouten in de pagina',not er); [print('  ',e) for e in er]; b.close()
print('KLAAR, fouten:',bad)
