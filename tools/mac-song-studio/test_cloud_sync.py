import io, json, os, tempfile, unittest, zipfile
from pathlib import Path
import cloud_pi, cloud_sync

class Relay(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        root=Path(d.name)
        self.cloud=root/'shared'
        self.library=root/'library'
        self.sid='a'*32
        self.folder=self.library/self.sid
        self.folder.mkdir(parents=True)
        (self.cloud/'Songs').mkdir(parents=True)
        (self.cloud/'Edits').mkdir()
        self.doc=dict(id=self.sid,title='Test',notes='Pi',pdfFile='main.pdf',updated='2026-01-01T00:00:00Z')
        (self.folder/'main.pdf').write_bytes(b'test')
        cloud_sync.atomic(self.folder/'song.json',self.doc)
        cloud_sync.atomic(self.cloud/'library.json',dict(version=1,songs=[]))
        self.writes=[]
        self.start=int(cloud_sync.stamp(self.doc['updated']).timestamp()*1000)
    def put(self,sid,suffix,body):
        self.writes.append(suffix)
        if suffix:
            cloud_sync.atomic(self.folder/'library-use.json',body)
        else:
            self.assertEqual(body['expectedUpdated'],self.doc['updated'])
            self.doc.update(notes=body['notes'],updated='2026-01-02T00:00:00Z')
            cloud_sync.atomic(self.folder/'song.json',self.doc)
    def call(self,q,output=None):
        return cloud_pi.execute(self.library,q,output,self.put)
    def sync(self):
        return cloud_sync.sync(self.cloud,self.call)
    def phone(self,name,**fields):
        by=name*32
        row={k:dict(value=v,at=self.start+dt,by=by) for k,(v,dt) in fields.items()}
        cloud_sync.atomic(self.cloud/'Edits'/(by+'.json'),{self.sid:row})
    def test_removed_song_not_republished(self):
        self.sync()
        path=self.cloud/'library.json'
        doc=json.loads(path.read_bytes())
        doc.update(songs=[],removed={self.sid:'2026-01-10T00:00:00Z'})
        cloud_sync.atomic(path,doc)
        package=self.cloud/'Songs'/(self.sid+'.zip')
        package.unlink()
        self.assertEqual(self.sync(),0)
        self.assertFalse(package.exists())
        self.assertEqual(json.loads(path.read_bytes()),doc)

    def test_round_trip(self):
        self.assertEqual(self.sync(),1)
        self.phone('b',notes=('new',200),favourite=(True,100))
        self.phone('c',notes=('old',150))
        self.assertEqual(self.sync(),1)
        with zipfile.ZipFile(self.cloud/'Songs'/(self.sid+'.zip')) as package:
            self.assertEqual(json.loads(package.read('song.json'))['notes'],'new')
        self.assertEqual(self.sync(),0)
        self.assertEqual(self.writes,['','/favourite'])
        self.doc.update(notes='later Pi',updated='2026-01-03T00:00:00Z')
        cloud_sync.atomic(self.folder/'song.json',self.doc)
        self.phone('c',notes=('late upload',300))
        self.sync()
        latest=json.loads((self.cloud/'Edits/pi.json').read_bytes())[self.sid]
        self.assertEqual(latest['notes']['value'],'later Pi')
        self.assertTrue(latest['favourite']['value'])
        self.assertEqual(len(self.writes),2)
    def test_clear_and_tie(self):
        self.phone('b',notes=('old',100))
        self.phone('c',notes=('',100))
        self.sync()
        self.assertEqual(self.doc['notes'],'')
    def test_stale_snapshot(self):
        expected=self.call({})[self.sid]
        self.doc.update(notes='concurrent',updated='2026-01-04T00:00:00Z')
        cloud_sync.atomic(self.folder/'song.json',self.doc)
        with self.assertRaises(ValueError):
            self.call(dict(id=self.sid,expected=expected,changes={'notes':'stale'}))
        self.assertFalse(self.writes)
    def test_import_during_export(self):
        other=dict(id='b'*32,title='Mobile import')
        def transfer(query,output=None):
            result=self.call(query,output)
            if output is not None:
                cloud_sync.atomic(self.cloud/'library.json',dict(version=1,songs=[other]))
            return result
        cloud_sync.sync(self.cloud,transfer)
        entries=json.loads((self.cloud/'library.json').read_bytes())['songs']
        self.assertIn(other,entries)
        self.assertEqual(len(entries),2)
    def test_interrupted_export(self):
        self.sync()
        old=(self.cloud/'library.json').read_bytes()
        self.doc.update(updated='2026-01-03T00:00:00Z',pdfFile='missing.pdf')
        cloud_sync.atomic(self.folder/'song.json',self.doc)
        with self.assertRaises(ValueError):self.sync()
        self.assertEqual((self.cloud/'library.json').read_bytes(),old)
    def delete(self,sid,updated):
        self.assertEqual((sid,updated),(self.sid,self.doc['updated']))
        self.assertTrue(list((self.cloud/'Recovery').glob('*-pi-*.zip')))
        self.folder.rename(self.library/'deleted')
        return dict(allDataDeleted=True)

    def queue(self,when='2026-02-01T00:00:00Z'):
        path=self.cloud/'library.json'
        cloud_sync.atomic(path,dict(version=1,songs=[],removed={self.sid:when},pendingPiRemoval={self.sid:when}))
        return path

    def test_edit_removes_both(self):
        self.sync()
        cloud_sync.remove_everywhere(self.cloud,self.call,self.delete,self.sid,self.doc['updated'])
        doc=json.loads((self.cloud/'library.json').read_bytes())
        self.assertFalse(doc['songs'])
        self.assertIn(self.sid,doc['removed'])
        self.assertFalse(doc['pendingPiRemoval'])
        self.assertEqual(len(list((self.cloud/'Recovery').glob('*.zip'))),2)
        self.assertFalse(self.folder.exists())

    def test_offline_retry(self):
        path=self.queue()
        def offline(*args):raise ConnectionError()
        with self.assertRaises(ValueError):cloud_sync.sync(self.cloud,self.call,offline)
        self.assertIn(self.sid,json.loads(path.read_bytes())['pendingPiRemoval'])
        cloud_sync.sync(self.cloud,self.call,self.delete)
        self.assertFalse(json.loads(path.read_bytes())['pendingPiRemoval'])
        self.assertFalse(self.folder.exists())

    def test_newer_pi_version(self):
        self.queue('2025-01-01T00:00:00Z')
        with self.assertRaisesRegex(ValueError,'Newer Pi'):cloud_sync.sync(self.cloud,self.call,self.delete)
        self.assertTrue(self.folder.exists())

    def test_reimport_during_backup(self):
        path=self.queue()
        def race(q,output=None):
            if output:cloud_sync.atomic(path,dict(version=1,songs=[dict(id=self.sid)]))
            return self.call(q,output)
        cloud_sync.sync(self.cloud,race,self.delete)
        self.assertTrue(self.folder.exists())
        self.assertTrue(json.loads(path.read_bytes())['songs'])

    def test_old_cloud_only_removal(self):
        cloud_sync.atomic(self.cloud/'library.json',dict(version=1,songs=[],removed={self.sid:'2026-02-01T00:00:00Z'}))
        cloud_sync.sync(self.cloud,self.call,self.delete)
        self.assertTrue(self.folder.exists())

if __name__=='__main__':unittest.main()
