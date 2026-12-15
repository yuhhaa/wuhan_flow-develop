from pathlib import Path
from zipfile import ZipFile
from lxml import etree
from PIL import Image, ImageDraw, ImageFont
root=Path('tmp/policy-reference')
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',14)
for folder in root.iterdir():
    if not folder.is_dir(): continue
    source=Path('D:/school/车流')/(folder.name+'.docx')
    if not source.exists(): continue
    with ZipFile(source) as z:
        tree=etree.fromstring(z.read('word/document.xml'))
        rels={r.get('Id'):r.get('Target') for r in etree.fromstring(z.read('word/_rels/document.xml.rels'))}
        ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
        pars=tree.xpath('//w:p',namespaces=ns)
        index=[]
        for i,p in enumerate(pars):
            for rid in p.xpath('.//a:blip/@r:embed',namespaces=ns):
                index.append((Path(rels.get(rid,'')).name, ' | '.join(''.join(q.xpath('.//w:t/text()',namespaces=ns)) for q in pars[max(0,i-1):i+3])[:180]))
        (folder/'image-index.txt').write_text('\n'.join(str(x) for x in index),encoding='utf8')
    pics=[]
    for path in folder.glob('image*'):
        try:
            im=Image.open(path); im.thumbnail((280,190));pics.append((path.name,im.copy()))
        except Exception: pass
    for batch in range(0,len(pics),16):
        part=pics[batch:batch+16];sheet=Image.new('RGB',(1200,230*((len(part)+3)//4)),'white');d=ImageDraw.Draw(sheet)
        for i,(name,im) in enumerate(part):
            x=(i%4)*300;y=(i//4)*230;sheet.paste(im,(x,y+25));d.text((x+5,y+3),name,font=font,fill='black')
        sheet.save(folder/f'contact-{batch//16}.png')
