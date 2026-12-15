import {natureServer} from '../nature/server.mjs';
natureServer('../tmp/visual-realism-pilot-build').listen(5297,'127.0.0.1',()=>console.log('http://127.0.0.1:5297/workspace'));
