"""Read RTL lyric words and chord occurrences using actual PDF word bounds.

English keeps its existing parser. Hebrew text from layout extraction can be
reversed, and proportional fonts cannot use a fixed character advance.
"""
import re
from lyric_language import tokens
from lyric_pdf_text import CHORD

SECTION=re.compile(r'^(?:פתיחה|מעבר|פזמון|בית|סיום|סולו)(?:\s|:|$)')

def extract(path,supported):
    import pymupdf
    lines=[];sequence=[];section='';started=False
    with pymupdf.open(path) as document:
        for page_no,page in enumerate(document,1):
            rows=[]
            for raw in sorted(page.get_text('words'),key=lambda w:((w[1]+w[3])/2,w[0])):
                item=dict(text=raw[4],x=raw[0],right=raw[2],y=(raw[1]+raw[3])/2,height=raw[3]-raw[1])
                if not rows or abs(item['y']-rows[-1][0]['y'])>.3*min(item['height'],rows[-1][0]['height']):rows.append([])
                rows[-1].append(item)
            pending=[];previous_y=None
            for row in rows:
                row.sort(key=lambda w:-w['right'])
                content=[w for w in row if w['text'].strip('|:–-()[]')]
                names=[w for w in content if CHORD.fullmatch(w['text'])]
                if names and len(names)==len(content):
                    pending=[];started=True
                    for word in names:
                        name=word['text'];index=len(sequence) if name in supported else None
                        pending.append(dict(index=index,name=name,right=word['right'],page=page_no))
                        if index is not None:sequence.append(name)
                    previous_y=row[0]['y'];continue
                text=' '.join(w['text'] for w in row)
                if SECTION.match(text):section=text;pending=[];previous_y=None;continue
                if not started or not pending or not re.search('[א-ת]',text):continue
                # Header/footer, diagrams and an unrelated next section never
                # inherit the previous chord row across a large vertical gap.
                if previous_y is None or row[0]['y']-previous_y>max(50,row[0]['height']*3):pending=[];continue
                positions=[]
                for word in row:
                    parts=[part for part in tokens(word['text']) if re.fullmatch('[א-ת]+',part)]
                    if not parts:continue
                    before=[h for h in pending if h['right']>=word['right']-3]
                    active=before[-1] if before else pending[0]
                    for part in parts:positions.append(dict(word=part,chord=active))
                if positions:
                    lines.append(dict(pdfLine=len(lines),section=section,text=text,words=[w['word'] for w in positions],positions=positions,page=page_no))
                    previous_y=row[0]['y']
    return lines,sequence
