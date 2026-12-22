import test_cloud_sync
from unittest.mock import patch
import cloud_sync,cloud_pi,zipfile,uuid,json
import unittest

class Images(unittest.TestCase):
    def setUp(self):
        self.fixture=test_cloud_sync.Relay()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        f=self.fixture
        self.edits=f.cloud/'ImageEdits'/f.sid
        self.edits.mkdir(parents=True)
        self.jpeg=bytes([255,216,255])+b'test image'
        self.id=uuid.uuid4().hex
        f.doc['images']=[]
        self.fixture.sync()

    def api(self,sid,op):
        f=self.fixture
        if op['remove']:
            i=next(i for i in f.doc['images'] if i['id']==op['id'])
            f.doc['images'].remove(i)
            (f.folder/i['file']).unlink()
        else:
            key=uuid.uuid4().hex
            f.doc['images'].append(dict(id=key,file='image-'+key,name='Mobile-'+op['id']+'.jpg'))
            (f.folder/('image-'+key)).write_bytes(self.jpeg)
        f.doc['updated']='2026-01-0'+str(int(f.doc['updated'][9])+1)+'T00:00:00Z'
        cloud_sync.atomic(f.folder/'song.json',f.doc)

    def test_add_replay_remove(self):
        f=self.fixture
        with patch.object(cloud_pi,'change_image',side_effect=self.api):
            add=self.edits/(self.id+'.add')
            add.write_bytes(self.jpeg)
            f.sync()
            with zipfile.ZipFile(f.cloud/'Songs'/(f.sid+'.zip')) as z:
                self.assertEqual(z.read(f.doc['images'][0]['file']),self.jpeg)
            add.write_bytes(self.jpeg)
            f.sync()
            self.assertEqual(len(f.doc['images']),1)
            (self.edits/(self.id+'.remove')).touch()
            f.sync()
            self.assertFalse(f.doc['images'])
            self.assertEqual(f.doc['notes'],'Pi')

    def test_remove_before_add(self):
        with patch.object(cloud_pi,'change_image') as api:
            (self.edits/(self.id+'.remove')).touch()
            self.fixture.sync()
            (self.edits/(self.id+'.add')).write_bytes(self.jpeg)
            self.fixture.sync()
            api.assert_not_called()
