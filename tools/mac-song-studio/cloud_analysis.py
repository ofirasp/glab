"""Process a private song staging directory. No Pi credentials or network relay."""
import hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
from xml.etree import ElementTree as ET

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import worker
from supplied_lyrics import stage as supply
from lyric_language import tokens

def dump(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,allow_nan=False))

def read(path):
    return json.loads(path.read_bytes())

def parse_sheet(path,work,engine):
    # Provide word boxes in the same schema consumed by Pi PdfChords.
    import pymupdf
    root=ET.Element('doc')
    with pymupdf.open(path) as pdf:
        if len(pdf)>100:raise ValueError('PDF exceeds 100 pages')
        for page in pdf:
            sheet=ET.SubElement(root,'page',width=str(page.rect.width),height=str(page.rect.height))
            lines={}
            for x,y,r,b,word,block,line,_ in page.get_text('words',sort=True):
                key=(block,line)
                if key not in lines:lines[key]=ET.SubElement(sheet,'line',yMin=str(y))
                ET.SubElement(lines[key],'word',xMin=str(x),yMin=str(y),xMax=str(r),yMax=str(b)).text=word
    dest=work/'boxes.xml'
    ET.ElementTree(root).write(dest,encoding='utf-8')
    return engine('sheet',dest)

def process(stage,work):
    tools=Path(os.environ.get('GPL_TOOLS_DIR',Path.home()/'Documents/Codex/GuitarPracticeLabTools'))
    os.environ['PATH']='/usr/local/bin:/opt/homebrew/bin:/Applications/ChatGPT.app/Contents/Resources:'+str(Path.home()/'Library/Application Support/dotnetup/dotnet')+':'+os.environ.get('PATH','')
    dotnet=shutil.which('dotnet')
    if not dotnet:raise ValueError('Install .NET 10 for chord analysis.')
    helper=worker.load_helper()
    env=os.environ.copy()
    env.pop('PYTHONPATH',None)
    env.update(TORCH_HOME=str(tools/'vocal-models'),OMP_NUM_THREADS='4')
    python=helper.prepare_runtime(tools,env)
    env=worker.lyric_environment(tools,python,env)
    deps=tools/'auto-pdf-libraries'
    if not (deps/'pymupdf').is_dir():
        subprocess.run([python,'-m','pip','install','--target',deps,'pymupdf==1.26.6'],check=True,env=env)
    sys.path[:0]=[str(deps),env['PYTHONPATH']]
    from pypdf import PdfReader
    from lyric_pdf_text import printed_lyric_lines
    dll=HERE/'analysis/CloudAnalysis.dll'
    if not dll.exists():dll=HERE/'analysis/bin/Release/net10.0/CloudAnalysis.dll'
    def engine(mode,path):
        return json.loads(subprocess.check_output([dotnet,dll,mode,path],env=env))
    meta=stage/'song.json'
    song=read(meta)
    for k in ('audioFile','backingFile','pdfFile'):
        name=song.get(k)
        if name and (name!=Path(name).name or not (stage/name).is_file() or (stage/name).is_symlink()):
            raise ValueError('Invalid song media')
    audio=stage/song['audioFile']
    original=work/'source.mp3'
    original.symlink_to(audio)
    digest=helper.digest(original).lower()
    duration=float(helper.audio_info(original)['format']['duration'])
    if not 0<duration<=900:raise ValueError('Full analysis supports recordings up to 15 minutes.')
    supplied=next((f.read_text(encoding='utf-8-sig') for f in [stage/'lyrics.txt',stage/'supplied-lyrics.txt'] if f.exists()),'')
    worker.stage('separate','Separating vocals with HTDemucs…')
    subprocess.run([python,'-m','demucs','--two-stems','vocals','-n','htdemucs','-d','cpu','--shifts','1','--segment','7','--overlap','0.25','-j','1','--out',work,original],env=env,check=True)
    stems=work/'htdemucs/source'
    vocals=stems/'vocals.wav'
    pair=work/'pair'
    pair.mkdir()
    _,backing=helper.encode_pair(original,stems/'no_vocals.wav',pair)
    if not song.get('backingFile') or song.get('backingMethod') in ('spectral-reduction','htdemucs'):
        if song.get('backingFile')=='backing.m4a' and audio.name!='backing.m4a':(stage/'backing.m4a').unlink()
        if audio.name=='backing.mp3':raise ValueError('Conflicting backing name')
        shutil.copyfile(backing,stage/'backing.mp3')
        song.update(backingFile='backing.mp3',backingMethod='htdemucs',backingDuration=duration)
    previous=song.get('chordAnalysis') or {}
    shift=previous.get('shift',0)
    rhythm=song.get('rhythm')
    if not (rhythm or {}).get('confirmed'):rhythm=None
    def analyze(sheet,hints=None):
        nonlocal rhythm
        request=work/'request.json'
        dump(request,dict(audio=str(original),backing=str(backing),shift=shift,sequence=sheet.get('sequence',[]),
                          loops=sheet.get('loops',[]),hints=hints,rhythm=rhythm))
        result=engine('audio',request)
        rhythm=result['rhythm']
        return result['analysis']
    if not song.get('pdfFile'):
        draft=dict(audioSha256=digest,duration=duration,analysis=analyze({}))
        generated=worker.create_auto_pdf(None,'Sheet',original,vocals,work/'draft',tools,python,env,shift,supplied,draft,song['title'])
        shutil.copyfile(generated,stage/'chords.pdf')
        song.update(pdfFile='chords.pdf',pdfKind='auto')
    for simple in (False,True):
        pdf=stage/('simple.pdf' if simple else song['pdfFile'])
        if not pdf.exists():continue
        sheet=parse_sheet(pdf,work,engine)
        pages=sheet['pages']
        sequence=sheet['sequence']
        hints=None
        if not simple:
            song['pages']=len(pages)
            text='\n'.join(p.extract_text(extraction_mode='layout') for p in PdfReader(pdf).pages)
            if supplied or sum(len(line['words']) for line in printed_lyric_lines(text))>=3:
                worker.stage('lyrics','Aligning vocals and checking lyric hints…')
                job=work/'lyrics'
                job.mkdir()
                if supplied:supply(job,supplied)
                context=dict(audioSha256=digest,sequence=sequence,sequenceSha256=hashlib.sha256('\n'.join(sequence).encode()).hexdigest())
                dump(job/'context.json',context)
                (job/'source.mp3').symlink_to(audio)
                (job/'source.pdf').symlink_to(pdf)
                cached=job/'separated/htdemucs/source/vocals.wav'
                cached.parent.mkdir(parents=True)
                cached.symlink_to(vocals)
                (job/'vocal-source.sha256').write_text(digest)
                subprocess.run([python,HERE/'lyric_hints.py','--job',job,'--models',tools/'vocal-models'],env=env,check=True)
                if (job/'lyric-hints.json').exists():
                    song['lyricHints']=read(job/'lyric-hints.json')
                    hints=song['lyricHints']['hints']
                song['timedLyrics']=[dict(text=x['text'],time=x['start']) for x in read(job/'vocals/alignment.json')['lines']]
        worker.stage('analyze','Analyzing chords and rhythm…')
        key='simpleChordAnalysis' if simple else 'chordAnalysis'
        if not (song.get(key) or {}).get('corrected'):song[key]=analyze(sheet,hints)
        if sequence:
            worker.stage('sync','Matching chord occurrences to the PDF…')
            runner=HERE/'pdf-sync-runner.cjs'
            if not runner.exists():runner=HERE.parents[1]/'src/GuitarPracticeLab.Web/wwwroot/pdf-sync-runner.cjs'
            payload=dict(song={k:song.get(k) for k in ('title','id','updated','extractionRules')},pages=pages)
            payload['song']['chordAnalysis']=song[key]
            plan=json.loads(subprocess.check_output(['node',runner],input=json.dumps(payload).encode(),env=env))
            state=stage/(plan['key']+'.json')
            if not state.exists():dump(state,plan['state'])
        for page in pages:
            for h in page['chords']:
                h['y']=(page['number']-1+h['y'])/len(pages)
                h['height']/=len(pages)
        song['simplePositions' if simple else 'sheetPositions']=pages
    song.update(rhythm=rhythm,duration=duration,processingEngine='htdemucs-pi-v1')
    dump(meta,song)
    if sum(f.stat().st_size for f in stage.iterdir())>512*1024*1024:raise ValueError('Completed package exceeds 512 MiB')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:process(Path(sys.argv[1]).resolve(),Path(tmp))
