"""Start the Pi build against an isolated library. Never use the live Pi for edit tests."""
import unittest,os,subprocess,tempfile,time,urllib.request,json,socket,hashlib,zipfile
from pathlib import Path
import cloud_pi,cloud_sync

@unittest.skipUnless(os.getenv('TEST_PI_DLL'),'Set TEST_PI_DLL for isolated endpoint tests')
class RoundTrip(unittest.TestCase):
 def test_edits(self):
    with tempfile.TemporaryDirectory() as tmp:
        d=Path(tmp); pi=d/'songs'; shared=d/'cloud';sid='a'*32;writer='1'*32
        folder=pi/sid;folder.mkdir(parents=True);(shared/'Songs').mkdir(parents=True)
        cloud_sync.atomic(shared/'library.json',dict(version=1,songs=[]))
        change=lambda t,n:[dict(time=t,name=n,pdfChordIndex=0)]
        original=dict(shift=0,changes=change(1,'C'),corrected=False)
        cloud_sync.atomic(folder/'song.json',dict(id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',title='Study',audioHash='HASH',
          audioFile='song.mp3',duration=60,updated='2025-01-01T00:00:00Z',chordAnalysis=original,
          timedLyrics=[dict(text='Test',time=0)],sheetPositions=[dict(number=1)]))
        (folder/'song.mp3').write_bytes(b'do not analyze or replace')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));addr='http://127.0.0.1:'+str(sock.getsockname()[1])
        proc=subprocess.Popen(['dotnet',os.environ['TEST_PI_DLL'],'--urls',addr],cwd=d,env=dict(os.environ,GUITAR_SONG_LIBRARY=str(pi),GUITAR_RECORDINGS_ROOT=str(d/'recordings')),stdout=subprocess.DEVNULL)
        try:
            url=addr+'/api/song-library'
            for _ in range(100):
                try:urllib.request.urlopen(url,timeout=1).close();break
                except OSError:time.sleep(.1)
            def write(song,suffix,body):
                req=urllib.request.Request(url+'/'+song+suffix,data=json.dumps(body).encode(),method='PUT',headers={'Content-Type':'application/json'})
                with urllib.request.urlopen(req) as r:r.read()
            def relay(q,output=None):return cloud_pi.execute(pi,q,output,write)
            def sync():return cloud_sync.sync(shared,relay)
            def phone(t,n,at):
                cloud_sync.atomic(shared/'Edits'/(writer+'.json'),{sid:{'mainTimeline':dict(at=at,by=writer,value=dict(audio='hash',changes=change(t,n)))}})
            def doc():return json.loads((folder/'song.json').read_bytes())
            sync()
            lesson='https://example.org/lesson?v=2'
            lessonEdit=dict(value=lesson,by=writer,at=int(time.time()*1000)-10000)
            cloud_sync.atomic(shared/'Edits'/(writer+'.json'),{sid:{'lessonUrl':lessonEdit}})
            sync()
            self.assertEqual(doc()['lessonUrl'],lesson)
            self.assertEqual(sync(),0)
            for lesson_url in ['https://example.org/new','']:
                write(sid,'',dict(lessonUrl=lesson_url))
                sync()
                row=json.loads((shared/'Edits'/'pi.json').read_bytes())[sid]
                self.assertEqual(row['lessonUrl']['value'],lesson_url)
                self.assertEqual(sync(),0)
            self.assertEqual(len(list((shared/'Songs').glob('*.zip'))),1)
            phone(1.5,'Dm',int(time.time()*1000)-5000)
            sync()
            self.assertEqual(doc()['chordAnalysis']['changes'],change(1.5,'Dm'))
            self.assertEqual(sync(),0)
            write(sid,'/chord-timeline',dict(audioVersion='song.mp3',variant='',previous=doc()['chordAnalysis'],analysis=dict(shift=0,changes=change(2,'Am'))))
            sync()
            clock=doc()['mainClock']['at']
            with zipfile.ZipFile(shared/'Songs'/(sid+'.zip')) as z:
                saved=json.loads(z.read('song.json'))
                self.assertEqual(saved['chordAnalysis']['changes'],change(2,'Am'))
                self.assertNotIn('pdfFile',saved)
                self.assertEqual(saved['timedLyrics'][0]['text'],'Test')
                self.assertEqual(z.read('song.mp3'),b'do not analyze or replace')
            phone(3,'G',clock-1);sync()
            self.assertEqual(doc()['mainClock']['by'],'pi')
            phone(3,'G',clock+1);sync()
            self.assertEqual(doc()['chordAnalysis']['changes'],change(3,'G'))
            self.assertEqual(sync(),0)
            def mark(at,start):
                rhythm=dict(bpm=90,meter='4/4',firstDownbeat=start,points=[dict(time=40,bpm=80,meter='3/4')])
                cloud_sync.atomic(shared/'Edits'/(writer+'.json'),{sid:{'rhythm':dict(at=at,by=writer,value=dict(audio='hash',rhythm=rhythm))}})
                sync()
            mark(clock-100,2)
            self.assertEqual(doc()['rhythm']['firstDownbeat'],2)
            write(sid,'/rhythm',dict(audioVersion='song.mp3',rhythm=dict(doc()['rhythm'],firstDownbeat=4)))
            at=doc()['rhythmClock']['at']
            mark(at-1,3)
            with zipfile.ZipFile(shared/'Songs'/(sid+'.zip')) as z:
                saved=json.loads(z.read('song.json'))
                self.assertEqual(saved['rhythm']['firstDownbeat'],4)
                self.assertEqual(saved['rhythmClock']['by'],'pi')
            mark(at+1,5)
            self.assertEqual(doc()['rhythm']['firstDownbeat'],5)
            self.assertEqual(doc()['rhythm']['points'][0]['time'],40)
            self.assertEqual(doc()['chordAnalysis']['changes'],change(3,'G'))
            self.assertEqual(sync(),0)
            self.assertEqual(len(list((shared/'Songs').glob('*.zip'))),1)
            import base64,uuid
            rid=str(uuid.uuid4())
            target=shared/'RiffEdits'
            target.mkdir()
            def mobile(at,start,identity=rid,device=writer):
                part=dict(id=identity,name='Test '+identity,start=start,end=12,bpm=90,beatsPerBar=4,pages=1,
                    notes=[dict(string=3,fret=5,beat=0,length=1,technique='')],riffClock=dict(at=at,by=device))
                packet=dict(audio='hash',part=part,pdf=base64.b64encode(b'%PDF-1.4 test').decode())
                cloud_sync.atomic(target/f'{sid}.{uuid.UUID(identity).hex}.{at}.{device}.json',packet)
            at=int(time.time()*1000)-2000
            mobile(at,1)
            sync()
            initial=doc()['riffs'][0]
            self.assertEqual(initial['start'],1)
            self.assertEqual(sync(),0)
            write(sid,'/riffs/'+rid,dict(initial,start=2,reviewed=True))
            clock=doc()['riffs'][0]['riffClock']
            self.assertEqual(clock['by'],'pi')
            mobile(clock['at']-1,3)
            sync()
            with zipfile.ZipFile(shared/'Songs'/(sid+'.zip')) as z:
                ref=json.loads(z.read('song.json'))['riffs'][0]
                self.assertEqual(ref['start'],2)
                self.assertEqual(z.read(ref['file']),b'%PDF-1.4 test')
            mobile(clock['at']+1,4)
            mobile(clock['at']+1,5,device='2'*32)
            mobile(at,6,identity=str(uuid.uuid4()))
            sync()
            self.assertEqual(sorted(p['start'] for p in doc()['riffs']),[5,6])
            self.assertEqual(sync(),0)
            self.assertEqual(doc()['chordAnalysis']['changes'],change(3,'G'))
            text='e|-2---|\nB|---3-|\nG|-----|\nD|-----|\nA|-----|\nE|-----|'
            req=urllib.request.Request(url+'/'+sid+'/riffs/text',data=json.dumps(dict(name='Pi tab',text=text)).encode(),
                method='POST',headers={'Content-Type':'application/json'})
            with urllib.request.urlopen(req) as reply:reply.read()
            sync()
            with zipfile.ZipFile(shared/'Songs'/(sid+'.zip')) as z:
                parts=json.loads(z.read('song.json'))['riffs']
                self.assertEqual(len({r['id'] for r in parts}),3)
                newest=next(p for p in parts if p['name']=='Pi tab')
                self.assertEqual(newest['riffClock']['by'],'pi')
                self.assertEqual(newest['tabText'],text)
                self.assertTrue(z.read(newest['file']).startswith(b'%PDF-'))
            self.assertEqual(sync(),0)
        finally:
            proc.terminate();proc.wait(timeout=10)
