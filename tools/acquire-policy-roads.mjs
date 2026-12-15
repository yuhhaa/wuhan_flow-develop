import fs from 'node:fs';
import path from 'node:path';
const dir=path.resolve('tools/geo-source/policy');fs.mkdirSync(dir,{recursive:true});
const names=['三阳路','京汉大道','硚口路','沿河大道','大兴一路','沿江大道','澳门路','建设大道','黄浦大街','解放大道','八一路','卓刀泉北路','东湖南路','东湖东路','沿湖大道','梨园广场北路','东湖路','楚汉路','中北路','洪山广场','二环线','珞狮路','珞狮南路','三环线','光谷大道','高新二路','珞喻东路','喻家湖路','团山路','鲁磨路','东湖绿道','杨春湖路','友谊大道','团结大道','站前路','黄鹤路','和谐路','白云路','临江大道','罗家港路','和平大道','建设八路','张公堤','东西湖大道','七雄路','东吴大道','九通路','金山大道','张柏公路','光谷三路','九峰一路','光谷五路','高新大道','武昌大道','纸坊大街','江夏大道','谭鑫培路','文化大道','金龙大街','黄陂大道','木兰大街','双凤大道','百秀街','百锦街','康居路','和居路','宜居路','工人村路','建设十一路'];
const query=`[out:json][timeout:90];way[highway][name~"${names.join('|')}"](30.32,114.03,30.93,114.57);out geom;`;
for(const endpoint of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter']){
 try{
 const response=await fetch(endpoint+'?data='+encodeURIComponent(query),{headers:{'User-Agent':'WuhanFlow-local-research/1.0'},signal:AbortSignal.timeout(110000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const raw=await response.text(),data=JSON.parse(raw);
 if(!data.elements?.length)throw Error('no elements');
 fs.writeFileSync(path.join(dir,'boundary-roads.json'),raw);
 fs.writeFileSync(path.join(dir,'acquisition.json'),JSON.stringify({endpoint,query,retrieved:'2026-10-10',ways:data.elements.length},null,2));
 console.log('Saved',data.elements.length,'named road ways');process.exit(0);
 }catch(e){console.log(endpoint,e.message);}
}
process.exitCode=1;
