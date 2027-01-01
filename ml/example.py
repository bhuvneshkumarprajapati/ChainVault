"""Generate a fictional scan for exercising the UI and the paired regression test."""
from PIL import Image, ImageDraw, ImageFont
import numpy as np

rng = np.random.default_rng(845)
noise = rng.normal(235, 5.5, (380, 548))
sheet = Image.fromarray(noise.astype('uint8'))
prefix = '/usr/share/fonts/truetype/dejavu/DejaVuSans'
heading = ImageFont.truetype(prefix+'-Bold.ttf', 23)
body = ImageFont.truetype(prefix+'.ttf', 19)
bold = ImageFont.truetype(prefix+'-Bold.ttf', 17)
ink = 39
draw = ImageDraw.Draw(sheet)
draw.text((32,25),'CHAINVAULT   /   DEMO SCAN',font=heading,fill=ink)
draw.line((32,71,516,71),fill=ink,width=2)
values = ['Training record', 'Project group', 'Reference', 'Score', 'Batch']
for i,(key, value) in enumerate(zip(values,['Example only','North','CV 78341','63 / 100','Q2 2026'])):
    y = 91 + 40*i
    draw.text((36,y),key,font=body,fill=ink)
    draw.text((315,y),value,font=bold,fill=ink)
draw.line((32,308,516,308),fill=ink)
draw.text((33,327),'SYNTHETIC SAMPLE   /   NO OFFICIAL VALUE',font=bold,fill=ink)
sheet.save('test/fixtures/scan-clean.png')
draw.rectangle((297,204,465,242),fill=252)
draw.text((315,211),'96 / 100',font=bold,fill=ink)
sheet.save('assets/scan-demo.png')
