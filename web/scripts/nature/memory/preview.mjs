import {natureServer} from '../server.mjs';
const context=process.argv.includes('--context');
const server=natureServer(context?'../tmp/nature-p11-context-build':'../tmp/nature-p11-build');
server.listen(Number(process.env.NATURE_PREVIEW_PORT??(context?5296:5295)),'127.0.0.1',()=>{
  console.log('http://127.0.0.1:'+server.address().port+'/workspace');
});
