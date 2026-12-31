from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import json,base64,html,os,sys
if len(sys.argv)>1:os.chdir(sys.argv[1])
shots=[]
for f in ['shots.json','signed-shots.json']:
 d=json.load(open(f));shots.extend(d['shots'])
native=Image.open(shots[0]['file']).size; w=234;h=round(w*native[1]/native[0]); pad=24; cols=4
canvas=Image.new('RGB',(pad+cols*(w+pad),100+((len(shots)+cols-1)//cols)*(h+64)), '#111512');draw=ImageDraw.Draw(canvas)
try:
 font=ImageFont.truetype('DejaVuSans.ttf',14);title=ImageFont.truetype('DejaVuSans-Bold.ttf',26)
except OSError:
 font=ImageFont.load_default(size=14);title=ImageFont.load_default(size=26)
draw.text((pad,20),'PlacesPlus · Mobile UI audit',font=title,fill='#e4ffda')
draw.text((pad,56),f'{native[0]} × {native[1]}  |  actual application screenshots · isolated fixtures',font=font,fill='#b2c1b2')
for i,s in enumerate(shots):
 x=pad+i%cols*(w+pad);y=92+i//cols*(h+64);draw.text((x,y),s['label'],font=font,fill='#e4ffda')
 im=Image.open(s['file']).convert('RGB').resize((w,h),Image.Resampling.LANCZOS);canvas.paste(im,(x,y+25));draw.rounded_rectangle((x-1,y+24,x+w,y+25+h),radius=12,outline='#5c7160',width=1)
canvas.save('mobile-artboard.png')
cards=''.join(f'<figure><figcaption>{html.escape(s["label"])}</figcaption><img src="data:image/png;base64,{base64.b64encode(Path(s["file"]).read_bytes()).decode()}" alt="{html.escape(s["label"])}"></figure>' for s in shots)
Path('mobile-artboard.html').write_text(f'<!doctype html><html><head><meta charset=utf-8><title>PlacesPlus mobile audit</title><style>body{{background:#141915;color:#d9f7d1;font:15px system-ui;margin:28px}}h1{{font-size:28px}}main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:25px}}figure{{margin:0}}figcaption{{margin:8px 0}}img{{width:100%;max-width:390px;border-radius:24px;border:1px solid #536153}}</style></head><body><h1>PlacesPlus mobile UI audit</h1><p>{len(shots)} actual {native[0]}×{native[1]} application screenshots with isolated sample data and offline map fixtures. No production records or credentials.</p><main>{cards}</main></body></html>')
