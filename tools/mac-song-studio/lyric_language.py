"""Script-aware lyric tokens shared by recognition, alignment and PDF mapping."""
import re,unicodedata
WORDPAT=re.compile(r"[A-Z]+(?:'[A-Z]+)*|[א-ת]+(?:['׳״][א-ת]+)*")

def clean_text(text):
    return ''.join(c for c in unicodedata.normalize('NFKD',text) if not unicodedata.combining(c)).upper().replace('’',"'")

def tokens(text):
    return [re.sub("['׳״]",'',word) if re.search('[א-ת]',word) else word for word in WORDPAT.findall(clean_text(text))]

def norm(text):
    return re.sub('[^A-Zא-ת]','',clean_text(text))

def language(text):
    return 'he' if len(re.findall('[א-ת]',text))>len(re.findall('[A-Za-z]',text)) else 'en'
