import {beforeEach,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({generate:vi.fn(),activate:vi.fn(),metrics:vi.fn(()=>({trips:1}))}));
vi.mock('../src/simulation/prebuiltReplay',()=>({loadDefaultDemo:mocks.generate,selectPrebuiltScenario:vi.fn(async()=>null),deferredReplayPair:vi.fn(()=>false),ensurePrebuiltDailyPair:vi.fn()}));
vi.mock('../src/simulation/daily',async()=>({...await vi.importActual('../src/simulation/daily'),dailyMetrics:mocks.metrics}));
vi.mock('../src/stores/app',async()=>{
 const {create}=await import('zustand');
 const useApp=create(()=>({active:{id:'original'},roads:{type:'FeatureCollection',features:[]},referenceRegions:[],filter:{regions:[],start:0,end:86400,classes:['light','medium','heavy','unknown'],energies:['electric','fuel','unknown'],operations:['Idle','Cruise','Accel','Decel','unknown']},setFilter:vi.fn()}));
 return {useApp,activateConfiguration:mocks.activate};
});
import {useApp} from '../src/stores/app';
import {useSimulation,runSimulation,cancelSimulation} from '../src/simulation/store';
import {defaultDailyInput} from '../src/simulation/daily';
let resolve:(x:unknown)=>void;
beforeEach(()=>{
 vi.clearAllMocks();
 useApp.setState({filter:{regions:[],start:0,end:86400,classes:['light','medium','heavy','unknown'],energies:['electric','fuel','unknown'],operations:['Idle','Cruise','Accel','Decel','unknown']}});
 useSimulation.setState({input:{...defaultDailyInput},status:'draft',runs:[],selected:null,error:''});
 mocks.generate.mockImplementation(()=>new Promise(r=>{resolve=r;}));
});
const fake=()=>({manifest:{data_version:'test-version'},regionVersion:'test-region',dailyPair:{baseline:{},policy:{daily:{trips:[]}},rules:[{policyVersion:'test-policy'}]}});
it('cancels generation on changed inputs and prevents a late activation',async()=>{
 const run=runSimulation();await vi.waitFor(()=>expect(mocks.generate).toHaveBeenCalled());
 useSimulation.getState().patch({fleet:48});resolve(fake());await run;
 expect(mocks.activate).not.toHaveBeenCalled();expect(useSimulation.getState().runs).toHaveLength(0);expect(useSimulation.getState().status).toBe('draft');
});
it('explicit cancellation prevents a delayed result and duplicate submits',async()=>{
 const run=runSimulation();await vi.waitFor(()=>expect(mocks.generate).toHaveBeenCalled());await runSimulation();expect(mocks.generate).toHaveBeenCalledTimes(1);
 cancelSimulation();resolve(fake());await run;expect(useSimulation.getState().status).toBe('cancelled');expect(mocks.activate).not.toHaveBeenCalled();
});
it('rejects stale filters and records real failures',async()=>{
 const run=runSimulation();await vi.waitFor(()=>expect(mocks.generate).toHaveBeenCalled());useApp.setState({filter:{...useApp.getState().filter,start:3600}});resolve(fake());await run;
 expect(useSimulation.getState().status).toBe('failed');expect(mocks.activate).not.toHaveBeenCalled();
 mocks.generate.mockRejectedValueOnce(Error('missing graph'));await runSimulation();expect(useSimulation.getState().error).toBe('missing graph');
});
it('completed history freezes its input and versions when the form changes',async()=>{
 const originalInput=structuredClone(useSimulation.getState().input);
 const run=runSimulation();await vi.waitFor(()=>expect(mocks.generate).toHaveBeenCalled());resolve(fake());await run;
 const history=useSimulation.getState().runs[0];
 expect(history).toMatchObject({datasetVersion:'test-version',regionVersion:'test-region',policyVersion:'test-policy',status:'completed',methodVersion:'daily-query-v1-clipped-activity'});
 expect(history.input).toEqual(originalInput);
 expect(history.input).not.toBe(useSimulation.getState().input);
 useSimulation.getState().patch({fleet:48,seed:originalInput.seed+1});
 expect(history.input).toEqual(originalInput);
 expect(useSimulation.getState().input.seed).not.toBe(history.input.seed);
 expect(history.filter).toMatchObject({start:0,end:86400,regions:[]});
});
