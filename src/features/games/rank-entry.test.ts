import { describe,it,expect } from "vitest";
import { selectRankPosition } from "./rank-entry";
const empty=():Record<number,string>=>({1:"",2:"",3:"",4:""});
describe("rank-only entry without duplicate players",()=>{
it("does not silently assign initial seat order",()=>expect(selectRankPosition(empty(),1,"4")).toEqual({1:"4",2:"",3:"",4:""}));
it("completes fourth place for all 24 possible rankings after only three choices",()=>{for(const a of["1","2","3","4"])for(const b of["1","2","3","4"].filter(p=>p!==a))for(const c of["1","2","3","4"].filter(p=>p!==a&&p!==b)){let s=empty();s=selectRankPosition(s,1,a);s=selectRankPosition(s,2,b);s=selectRankPosition(s,3,c);expect(new Set(Object.values(s)).size).toBe(4);expect(s[4]).toBe(["1","2","3","4"].find(p=>![a,b,c].includes(p)));}});
it("swaps occupied places so an already completed ranking can be corrected directly",()=>{const current={1:"1",2:"2",3:"3",4:"4"};expect(selectRankPosition(current,1,"4")).toEqual({1:"4",2:"2",3:"3",4:"1"});expect(current).toEqual({1:"1",2:"2",3:"3",4:"4"});});
it("moves an assigned player instead of duplicating it in an incomplete form",()=>expect(selectRankPosition({1:"2",2:"",3:"",4:""},2,"2")).toEqual({1:"",2:"2",3:"",4:""}));
it("allows a choice to be cleared",()=>expect(selectRankPosition({1:"1",2:"2",3:"3",4:"4"},1,"")[1]).toBe(""));
it("ignores invalid ranks and positions",()=>{expect(selectRankPosition(empty(),5,"1")).toEqual(empty());expect(selectRankPosition(empty(),1,"999")).toEqual(empty());});
});