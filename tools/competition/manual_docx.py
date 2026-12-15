"""Build the local product manual from this release's reviewed Markdown and screenshots."""
import re
from pathlib import Path
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[2]
MANUAL = ROOT/'docs/product-manual'
doc = Document()
doc.core_properties.title = 'WUHAN FLOW 使用说明与核心算法'
doc.core_properties.subject = '2026 年 11 月 23 日本机版本'
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21)
sec.top_margin, sec.bottom_margin = Cm(2.0), Cm(1.9)
sec.left_margin, sec.right_margin = Cm(2.15), Cm(2.15)
sec.header_distance,sec.footer_distance=Cm(.9),Cm(.9)

def font(style, name, size, color):
    style.font.name = name
    style.font.size = Pt(size)
    style.font.color.rgb = RGBColor.from_string(color)
    style._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),name)

font(doc.styles['Normal'],'微软雅黑',10.5,'192D39')
base=doc.styles['Normal'].paragraph_format
base.space_after=Pt(7)
base.line_spacing=1.27
for style,size,color in [('Title',26,'101B20'),('Heading 1',20,'162F39'),('Heading 2',14,'194E51'),
                         ('Caption',9,'3C5962')]:
    font(doc.styles[style],'微软雅黑',size,color)
    doc.styles[style].paragraph_format.space_after=Pt(8)
    doc.styles[style].paragraph_format.space_before=Pt(4)
title_pr=doc.styles['Title']._element.get_or_add_pPr()
for border in title_pr.findall(qn('w:pBdr')):
    title_pr.remove(border)
header=sec.header.paragraphs[0]
header.add_run('WUHAN FLOW   /   武汉货运交通分析').bold=True
header.alignment=WD_ALIGN_PARAGRAPH.RIGHT
foot=sec.footer.paragraphs[0]
foot.alignment=WD_ALIGN_PARAGRAPH.RIGHT
foot.add_run('本机验收版    2026.11.23     ·     ')
field=OxmlElement('w:fldSimple')
field.set(qn('w:instr'),'PAGE')
foot._p.append(field)

def clean(t):
    return re.sub(r'\[([^\]]+)\]\([^)]+\)',r'\1',t).replace('`','').replace('**','').strip()

def sections(filename):
    text=(MANUAL/filename).read_text(encoding='utf8')
    part=re.split(r'^## (.+)$',text,flags=re.M)
    return {part[i]:part[i+1].strip().splitlines() for i in range(1,len(part),2)}

def image(src,caption,width=16.1):
    p=doc.add_paragraph()
    p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after=Pt(1)
    p.paragraph_format.keep_with_next=True
    p.add_run().add_picture(str((MANUAL/src).resolve()),width=Cm(width))
    cap=doc.add_paragraph(caption,'Caption')
    cap.alignment=WD_ALIGN_PARAGRAPH.CENTER

def table(rows):
    rows=[[clean(s) for s in line.strip('|').split('|')] for line in rows if not line.startswith('|---')]
    t=doc.add_table(rows=0,cols=len(rows[0]))
    t.style='Light Shading Accent 1'
    widths={'顶部导航':[4,12.5],'用途':[3,8,5.5],'方法':[1.4,9.8,5.3],'求解状态':[5.5,11]}.get(rows[0][0])
    if widths:
        t.autofit=False
        for column,width in zip(t.columns,widths):column.width=Cm(width)
    for n,row in enumerate(rows):
        cells=t.add_row().cells
        trpr=cells[0]._tc.getparent().get_or_add_trPr()
        trpr.append(OxmlElement('w:cantSplit'))
        for col,(cell,txt) in enumerate(zip(cells,row)):
            if widths:cell.width=Cm(widths[col])
            p=cell.paragraphs[0]
            p.paragraph_format.space_after=Pt(4)
            p.paragraph_format.space_before=Pt(4)
            p.paragraph_format.line_spacing=1.12
            r=p.add_run(txt)
            r.font.size=Pt(9.25)
            r.bold=n==0
            r.font.color.rgb=RGBColor.from_string('FFFFFF' if n==0 else '1C3239')
            sh=OxmlElement('w:shd')
            sh.set(qn('w:fill'),'28545C' if not n else 'F0F5F5' if n%2 else 'FFFFFF')
            cell._tc.get_or_add_tcPr().append(sh)

def body(lines, skip_images=False):
    i=0
    while i<len(lines):
        line=lines[i].strip()
        i+=1
        if line.startswith('|'):
            block=[line]
            while i<len(lines) and lines[i].startswith('|'):
                block.append(lines[i])
                i+=1
            table(block)
        elif line.startswith('!['):
            cap,path=re.match(r'!\[([^\]]+)\]\(([^)]+)\)',line).groups()
            if not skip_images:
                image(path,cap)
        elif line:
            doc.add_paragraph(clean(line).removeprefix('- '))

def page(title):
    doc.add_page_break()
    doc.add_heading(title,1)

u=sections('用户使用说明.md')
a=sections('核心算法说明.md')
doc.add_paragraph('WUHAN FLOW 使用说明与核心算法','Title')
doc.add_paragraph('2026 年 11 月 23 日  ·  本机验收版')
doc.add_paragraph('本手册供运输业务人员、政策评估人员和技术复核人员使用。默认车辆和任务来自合成实验，地图中的政策为假设。先核对任务完成情况，再比较同一批运输的里程和估算排放。')
doc.add_heading('启动与入口',2)
body(u['启动与入口'])
doc.add_heading('AI 智能助手',2)
body(u['通用 AI 问答'])
doc.add_heading('阅读顺序',2)
doc.add_paragraph('第 2 至 5 页说明地图、路线、政策、实验和数据配置操作。第 6 至 9 页给出求解范围、恢复方法和核算分母。末页列出仍需要独立证据的事项与参考资料。')
page('地图回放与服务完成情况')
body(u['查看地图与比较车流'])
page('规划运输并查看路线')
body(u['规划一次运输并编辑政策'],True)
image('../algorithm-correction/screenshots/1440-routes.png','图 2  在路线对比中选择方案并播放')
page('批量节能评估与复现')
body(u['批量评估与复现'])
doc.add_paragraph('在固定实验中，执行政策后共同任务的估算排放增加 42.81 kg CO₂。优化路线与发车后，另一组共同任务的估算排放减少 20.07 kg CO₂。每段比较各有 183 项，另外恢复的 3 项计入完成量。')
page('本机数据接入与受控处理')
body(u['数据接入与 GPS 高级处理'])
page('算法介绍与道路通行条件')
body(a['算法与版本'])
doc.add_heading('路网与限行',2)
body(a['路网与限行'])
page('发车时刻与路线求解')
body(a['发车与路线搜索'])
page('GPS 清洗与压缩保真')
body(a['GPS 清洗与压缩'])
page('能耗估算与配对比较')
body(a['能耗与可比样本'])
doc.add_heading('固定实验复核',2)
doc.add_paragraph('原归档 192 项逐项复算，返回路径的方向、转向、时限和估算值经另一套 Python 实现核验。大图未返回路线的 15 个情景结果没有一般无解证书。')
page('已知限制与参考文献')
doc.add_heading('证据边界',2)
doc.add_paragraph('采集设备的坐标偏移、真实道路通行资格、人工标注的停留与逐边路线、车队油电耗及当地电力因子均未取得独立验证。本机软件验收不能代替道路调查、执法核验或实车排放测量。')
doc.add_paragraph('B4 原始与恢复两侧的 13 个参考面进出事件均保留，但线性插值穿越时刻最多相差 0.374 秒。在构造的政策切换临界时刻，两侧可产生相反判定。涉及精确边界的业务应保留无损原始观测并允许拒判。')
doc.add_paragraph('大图发车优化使用有限候选和搜索预算。实时工作台使用合成回放，聊天服务只接收用户主动输入的文字。真实模型的端到端响应仍需使用获准的模型地址、模型名和密钥验证。')
doc.add_heading('复核材料与参考文献',2)
body(a['验证与参考文献'])
doc.add_paragraph('同版材料位于 docs/algorithm-correction、docs/ai-assistant 和 docs/product-manual。修复后的功能-算法对应表.csv 提供页面、函数、版本、检验和限制之间的对应关系。')
doc.save(MANUAL/'WUHAN FLOW 使用说明与核心算法.docx')
