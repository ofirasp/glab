import urllib.request as u, urllib.error, json, re, time, subprocess,os,sys
from pathlib import Path
server=Path(sys.argv[1]).resolve()
base='http://127.0.0.1:52914/r/'
def req(path, body=None, code=200, method=None):
    r=u.Request(base+path,body,{'Content-Type':'application/json'},method=method)
    try: res=u.urlopen(r,timeout=5)
    except urllib.error.HTTPError as e: res=e
    assert res.status==code,(path,res.status,res.read()[:240])
    return res.read()
with subprocess.Popen(['dotnet','RoutineLinks.dll','--urls',base[:-3]],env=dict(os.environ,ASPNETCORE_ENVIRONMENT="Development"),cwd=server) as proc:
 try:
    for _ in range(100):
        if proc.poll()!=None:raise RuntimeError('startup')
        try:req('demo');break
        except urllib.error.URLError:time.sleep(.15)
    req('demo',method='HEAD')
    assert req('brand.png').startswith(b'\x89PNG')
    sample=json.loads(req('demo/data'))
    sample['name']='תרגול & <practice> "Test"'
    sample['steps'][-1]['songTitles']['example-song']='עברית'
    data=json.dumps(sample,ensure_ascii=False).encode()
    url=json.loads(req('api/routines',data,201))['url']
    assert re.fullmatch('https://bna.co.il/r/[a-z0-9]{20}',url)
    token=url.split('/')[-1]
    html=req(token).decode()
    assert all(x in html for x in ['og:image','og:title','og:description',url,'3 exercises','7:00','&lt;practice&gt;'])
    assert 'example-song' not in html and 'עברית' not in html
    assert req(token+'/data')==data==req(token+'/download')
    req('App_Data/routines/'+token+'.glroutine',code=404)
    req('api/routines',b'{}',400)
    req('api/routines',b'x'*524289,413)
    req('api/routines',json.dumps(dict(sample,audio='no')).encode(),400)
    file=server/'App_Data/routines'/(token+'.glroutine')
    os.utime(file,(0,0));req(token,code=404);req(token+'/data',code=404)
    for i in range(11):req('api/routines',b'{}',400)
    req('api/routines',data,429)
    print('PASS preview, unicode, download, private storage, validation, expiry, throttling')
 finally:proc.terminate()
