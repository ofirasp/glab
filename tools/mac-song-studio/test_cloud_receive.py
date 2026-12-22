import hashlib, json, tempfile, unittest, zipfile
from pathlib import Path
import cloud_sync, cloud_pi

class ReceiveTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        d=Path(temp.name)
        self.pi=d/'pi'
        self.cloud=d/'cloud'
        self.pack=self.cloud/'Songs'
        self.pack.mkdir(parents=True)
        self.sid='b'*32
        seed=self.pi/('a'*32)
        seed.mkdir(parents=True)
        self.date='2026-01-01T00:00:00Z'
        cloud_sync.atomic(seed/'song.json',dict(id=seed.name,title='Seed',updated=self.date))
        cloud_sync.atomic(self.cloud/'library.json',dict(version=1,songs=[]))
        self.calls=0
        self.sync()
        self.add(self.sid)
    def add(self,sid,title='New',data=b'audio',extra=None):
        meta=dict(id=sid,title=title,updated=self.date,audioFile='song.mp3',
            audioHash=hashlib.sha256(data).hexdigest(),chordAnalysis=dict(changes=[dict(time=2,name='F')]))
        path=self.pack/(sid+'.zip')
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('song.json',json.dumps(meta))
            z.writestr('song.mp3',data)
            if extra:z.writestr(extra,b'test')
        manifest=self.cloud/'library.json'
        doc=json.loads(manifest.read_bytes())
        doc['songs'].append(dict(id=sid,title=title,updated=self.date,sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
        cloud_sync.atomic(manifest,doc)
    def sync(self,verify=None):
        def call(req,output=None):return cloud_pi.execute(self.pi,req,output)
        def send(entry,path):
            self.calls+=1
            with path.open('rb') as f:return cloud_pi.receive(self.pi,entry,f,verify)
        call.send=send
        return cloud_sync.sync(self.cloud,call)
    def reprocess(self,processed=True):
        path=self.pack/(self.sid+'.zip')
        manifest=self.cloud/'library.json'
        doc=json.loads(manifest.read_bytes())
        entry=next(e for e in doc['songs'] if e['id']==self.sid)
        with zipfile.ZipFile(path) as z:meta=json.loads(z.read('song.json'))
        pdf=b'%PDF-1.4 test'
        meta.update(updated='2026-01-03T00:00:00Z',processingEngine='htdemucs-ios-v1',
                    pdfFile='chords.pdf',pdfKind='auto',mobileSheet='v1',blueChords=True,
                    pages=2,pdfHash=hashlib.sha256(pdf).hexdigest(),sheetPositions=[dict(number=1)],
                    timedLyrics=[dict(text='שלום',time=4)],cues=[dict(page=1,time=4)],
                    rhythm=dict(bpm=85),chordAnalysis=dict(changes=[dict(time=4,name='G')]))
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('song.json',json.dumps(meta))
            z.writestr('song.mp3',b'audio')
            z.writestr('chords.pdf',pdf)
        entry.update(updated=meta['updated'],sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        if processed:entry['processed']=True
        cloud_sync.atomic(manifest,doc)
        return meta
    def test_refresh_existing(self):
        self.sync()
        folder=self.pi/self.sid
        path=folder/'song.json'
        original=json.loads(path.read_bytes())
        original.update(notes='Keep me',riffs=[dict(id='c'*32)],rhythm=dict(confirmed=True,bpm=94))
        cloud_sync.atomic(path,original)
        inode=(folder/'song.mp3').stat().st_ino
        meta=self.reprocess()
        self.add('d'*32,'Simultaneous import',b'another')
        self.assertEqual(self.sync(),2)
        updated=json.loads(path.read_bytes())
        for key in ('cues','timedLyrics','sheetPositions','pages','blueChords','chordAnalysis'):
            self.assertEqual(updated[key],meta[key])
        for key in ('notes','riffs','rhythm','id'):self.assertEqual(updated[key],original[key])
        self.assertEqual((folder/'song.mp3').stat().st_ino,inode)
        self.assertEqual((folder/'chords.pdf').read_bytes(),b'%PDF-1.4 test')
        self.assertEqual(self.sync(),0)
        self.assertEqual(self.calls,2)
        self.assertEqual(len(list(self.pi.iterdir())),3)
        for path in self.pack.glob('*.zip'):self.assertTrue(zipfile.is_zipfile(path))
    def test_unmarked_mobile_revision(self):
        self.sync()
        self.reprocess(False)
        self.assertEqual(self.sync(),1)
        self.assertEqual(self.sync(),0)
    def test_wrong_recording(self):
        self.sync()
        self.reprocess()
        folder=self.pi/self.sid
        before=(folder/'song.json').read_bytes()
        (folder/'song.mp3').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError,'New.*Recording changed'):self.sync()
        self.assertEqual(before,(folder/'song.json').read_bytes())
        self.assertFalse((folder/'chords.pdf').exists())
    def test_preserves_analysis_and_retries(self):
        self.assertEqual(self.sync(),1)
        self.assertEqual(self.sync(),0)
        self.assertEqual(self.calls,1)
        self.assertEqual(json.loads((self.pi/self.sid/'song.json').read_bytes())['chordAnalysis']['changes'],[dict(time=2,name='F')])
    def test_duplicates(self):
        self.sync()
        self.add('c'*32,'Other title')
        self.add('d'*32,' NEW ',b'other')
        with self.assertRaisesRegex(ValueError,'2 songs'):self.sync()
        self.assertEqual(len(list(self.pi.iterdir())),2)
    def test_corruption(self):
        with (self.pack/(self.sid+'.zip')).open('ab') as f:f.write(b'changed')
        with self.assertRaises(ValueError):self.sync()
        self.assertFalse((self.pi/self.sid).exists())
    def test_rollback(self):
        def fail(sid):raise ValueError('failed load')
        with self.assertRaises(ValueError):self.sync(fail)
        self.assertFalse((self.pi/self.sid).exists())
        self.assertEqual(self.sync(),1)
    def test_path_traversal(self):
        self.add('c'*32,'Escaping',b'other','../outside.txt')
        with self.assertRaises(ValueError):self.sync()
        self.assertFalse((self.pi/('c'*32)).exists())
