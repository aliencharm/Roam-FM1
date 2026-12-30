# Offline glyph rasterization for the SDL text atlas
from PIL import ImageFont
font=ImageFont.truetype('/usr/share/fonts/truetype/open-sans/OpenSans-Semibold.ttf',36)
widths=[]
with open('font.h','w') as f:
 print('static const unsigned char glyphs[95][48][40]={',file=f)
 for i in range(32,127):
  m,(x,y)=font.getmask2(chr(i),mode='L')
  widths.append(round(font.getlength(chr(i))))
  buf=bytearray(48*40)
  for j,v in enumerate(m):
   if v:buf[(y+j//m.size[0])*40+x+1+j%m.size[0]]=v
  print('{'+','.join(str(v) for v in buf)+'},',file=f)
 print('};\nstatic const unsigned char advance[]={'+','.join(map(str,widths))+'};',file=f)
