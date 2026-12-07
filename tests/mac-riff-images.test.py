"""Exercise real Mac recognition, then the Pi tab-note reader on local images.

Run with PyMuPDF, GPL_RIFF_IMAGE_HELPER and GPL_TEST_DOTNET configured.
No live song or Pi data is changed.
"""
import gzip,importlib.util,json,os,subprocess,tempfile,xml.etree.ElementTree as ET
from pathlib import Path
import fitz

repo=Path(__file__).resolve().parents[1]
helper=Path(os.environ['GPL_RIFF_IMAGE_HELPER']).resolve()
dotnet=Path(os.environ['GPL_TEST_DOTNET']).resolve()
reader=repo/'tests/RiffChecks/bin/Debug/net10.0/RiffChecks.dll'
spec=importlib.util.spec_from_file_location('riff_images',repo/'tools/mac-song-studio/riff_images.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

with tempfile.TemporaryDirectory(prefix='glab-riff-image-') as tmp:
 root=Path(tmp);raster=fitz.Pixmap(gzip.decompress((repo/'tests/fixtures/riffs/wanted-single-bar.pgm.gz').read_bytes()))
 expected=[(5,3),(4,0),(4,3),(4,0),(1,0),(2,3),(2,3),(3,2),(5,0),(5,0)]
 def notes(image):
  pdf,info=module.prepare_riff_file(image,helper=helper,cache=root/'cache')
  stamp=pdf.stat().st_mtime_ns;again,_=module.prepare_riff_file(image,helper=helper,cache=root/'cache')
  assert again==pdf and again.stat().st_mtime_ns==stamp,'Retries reuse byte-identical recognized PDFs'
  document=fitz.open(pdf);page=document[0];xml=ET.Element('doc');target=ET.SubElement(xml,'page',width=str(page.rect.width),height=str(page.rect.height))
  for x0,y0,x1,y1,text,*_ in page.get_text('words'):ET.SubElement(target,'word',xMin=str(x0),xMax=str(x1),yMin=str(y0),yMax=str(y1)).text=text
  bbox=root/'bbox.xml';pgm=root/'raster.pgm';output=root/'notes.json';ET.ElementTree(xml).write(bbox)
  scale=min(1,1600/max(page.rect.width,page.rect.height));page.get_pixmap(matrix=fitz.Matrix(scale,scale),colorspace=fitz.csGRAY,alpha=False).save(pgm)
  subprocess.run([str(dotnet),str(reader),'--notes',str(bbox),str(pgm),str(output)],check=True,stdout=subprocess.DEVNULL)
  return [(n['string'],n['fret']) for n in json.loads(output.read_text())],info
 for extension in ('png','jpg'):
  image=root/('Printed tab.'+extension);raster.save(image)
  actual,info=notes(image);assert actual==expected,(extension,actual);assert info['recognizedFrets']==10
 print('PASS PNG/JPG printed riff: all 10 notes on the correct strings, without bar-number/rhythm false notes')
 # A second real raster contains two-digit frets and open bass notes.
 document=fitz.open();page=document.new_page(width=1000,height=300)
 for row in range(6):page.draw_line((20,70+row*30),(980,70+row*30),color=(0,0,0),width=.6)
 example=[(4,0,60),(3,14,130),(1,13,200),(3,14,270),(4,0,340),(3,12,410),(1,12,480),(3,12,550),(4,0,620),(3,10,690),(1,10,760),(3,10,830)]
 for string,fret,x in example:
  text=str(fret);y=70+(string-1)*30;width=fitz.get_text_length(text,fontname='cour',fontsize=22)
  page.draw_rect(fitz.Rect(x-2,y-14,x+width+2,y+14),color=(1,1,1),fill=(1,1,1));page.insert_text((x,y+7),text,fontname='cour',fontsize=22,color=(0,0,0))
 high=root/'High frets.jpg';page.get_pixmap(matrix=fitz.Matrix(2,2)).save(high)
 actual,info=notes(high);assert actual==[(s,f) for s,f,_ in example],actual
 print('PASS JPG two-digit frets 10/12/13/14 remain individual notes, with correct open bass strings')
 # A real screenshot uses light gray staff rules, thick repeat strokes and a
 # hammer-on arc. Those marks must not become notes or hide the open strings.
 light=repo/'tests/fixtures/riffs/light-gray-repeats.png'
 light_expected=[(4,2),(6,0),(5,0),(5,2),(6,0),(4,0),(6,0),(4,2),(6,0),
                 (1,0),(2,0),(3,1),(4,2),(6,0),(1,0),(2,0),(3,1),(4,2)]
 for extension in ('png','jpg'):
  image=root/('Light gray tab.'+extension);fitz.Pixmap(fitz.Pixmap(light),0).save(image)
  actual,info=notes(image);assert actual==light_expected,(extension,actual)
  assert info['recognizedFrets']==18,info
 print('PASS supplied light-gray PNG/JPG: all 18 frets on the correct strings, without repeat/bar-stroke false notes')
 blank=fitz.open();blank.new_page(width=200,height=100);image=root/'No tab.jpg';blank[0].get_pixmap().save(image)
 actual,info=notes(image);assert actual==[] and info['recognizedFrets']==0
 invalid=root/'Invalid.jpg';invalid.write_bytes(b'not an image')
 try:module.prepare_riff_file(invalid,helper=helper,cache=root/'cache');raise AssertionError('Invalid image accepted')
 except ValueError:pass
 print('PASS blank/corrupt image handling and stable cached conversions for duplicate-safe retries')
