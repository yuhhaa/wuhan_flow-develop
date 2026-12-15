import {open,out} from './browser.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const data=JSON.parse(readFileSync(out+'city.json'))
assert(data.passed&&data.districts.length===13)
const card=(path,name,text)=>`<a href="${path}.png"><img alt="${name}" src="${path}.png"><div><b>${name}</b><span>${text}</span></div></a>`
const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>武汉 13 区三维取景 · WUHAN FLOW</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:2100px;background:#0d1a21;color:#ebfaf7;padding:40px;font:16px/1.5 'Microsoft YaHei',sans-serif}
header{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}small{letter-spacing:.16em;color:#77e7cf;font-weight:bold}
h1{font-size:29px;margin:4px 0}p{color:#a8c2d1;margin:0}main{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}
a{border:1px solid #294851;color:inherit;text-decoration:none;background:#152a34;border-radius:8px;overflow:hidden}a:hover{border-color:#6adfc9}
img{display:block;width:100%;height:auto}a div{display:flex;align-items:baseline;justify-content:space-between;padding:10px 14px}
span{color:#a2c2cb;font-size:14px}footer{color:#9fbac6;margin-top:21px}@media(max-width:1350px){main{grid-template-columns:repeat(2,1fr)}}
@media(max-width:760px){body{padding:18px}main{grid-template-columns:1fr}header{display:block}span{font-size:12px}}
</style><header><div><small>WUHAN FLOW　 /　 2.5</small><h1>武汉 13 区 · 三维工作台取景记录</h1></div><p>Edge · 1600 × 960　｜　点击卡片查看原图</p></header>
<main>${data.districts.map((d,i)=>card('district-'+String(i+1).padStart(2,'0'),d.name,'程序化 '+d.sim+'　OSM '+d.real)).join('')}
${card('east-lake','东湖磨山','地形与湖泊')}${card('dunkou','沌口','道路与厂房')}${card('mulan','木兰山','山地与林地')}</main>
<footer>数字为当前视口命中的建筑图层要素，可含相邻区及切片重复。0 表示该视角未命中。程序化建筑和示意高度不用于实测。底图与道路数据 © OpenStreetMap contributors。</footer></html>`
writeFileSync(out+'districts.html',page)
const browser=await open()
try{
 const p=await browser.newPage({viewport:{width:1960,height:1180}})
 await p.goto(pathToFileURL(out+'districts.html').href)
 assert(await p.evaluate(()=>[...document.images].every(img=>img.complete&&img.naturalWidth===1600)))
 await p.screenshot({path:out+'districts.png',fullPage:true})
}finally{await browser.close()}
