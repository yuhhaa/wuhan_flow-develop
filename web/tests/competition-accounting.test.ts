import { expect,it } from "vitest";
import { evaluate,defaults,shortest } from "../src/competition/planner";
import type {Arc,Graph} from "../src/demo/DemoOdSchedule";

it("includes depot energy in scenario cost and keeps fuel and CO2 units distinct",()=>{
 const a:Arc={id:"a",way:"w",from:"1",to:"2",a:[114,30],b:[114.01,30],meters:1000,level:"primary",oneway:true,reverse:false,regions:[]};
 const g:Graph={arcs:[a],outgoing:new Map([["1",[a]]]),rejected:[],allowed:()=>true};
 const q={...defaults,baseRate:20,carbonFactor:3,speedPenalty:0,idleRate:2};
 const route=shortest(g,"1","2","energy",q,new Set())!;
 const p=evaluate(g,route,q,q.departure+1800,[],"1","2").plan!;
 expect(p.waitEnergy).toBe(1);expect(p.energy).toBeCloseTo(1.2);expect(p.kg).toBeCloseTo(3.6);
 expect(p.waitS+p.driveS).toBeCloseTo(p.arrive-q.departure);
 const off=evaluate(g,route,{...q,idleRate:0},q.departure+1800,[],"1","2").plan!;
 expect(off.kg).toBeCloseTo(.6);
});
