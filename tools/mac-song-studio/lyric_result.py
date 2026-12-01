"""Successful checks can legitimately produce no safe lyric hints."""
import json

INSUFFICIENT='Finished checking the lyrics, but too few reliable matches were found. No new hints were saved.'

def write_result(job,context,hints):
    document=job/'lyric-hints.json'
    previous=context.get('lyricHintCount',0) if (job/'supplied-lines.json').exists() and context.get('lyricHintStatus')=='ready' else 0
    if len(hints)<max(3,previous):
        document.unlink(missing_ok=True)
        result=dict(status='insufficient-evidence',count=len(hints),message='The supplied lyrics produced fewer reliable matches. Your existing lyric hints were kept.' if previous>=3 and len(hints)<previous else INSUFFICIENT)
    else:
        document.write_text(json.dumps({'audioSha256':context['audioSha256'],'sequenceSha256':context['sequenceSha256'],'hints':hints},indent=2))
        result=dict(status='prepared',count=len(hints),message=f'Prepared {len(hints)} word hints. These guide the PDF sequence; they are not exact chord-change times.')
    (job/'lyric-result.json').write_text(json.dumps(result,indent=2))
    return result

def read_result(job):
    status=job/'lyric-result.json'
    if status.exists():
        result=json.loads(status.read_text())
        if result['status']=='insufficient-evidence':return None,result['message']
    return json.loads((job/'lyric-hints.json').read_text()),''
